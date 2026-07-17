import Capacitor
import Foundation
import Speech

/// Native pipeline for the Interview Profiling app.
///
/// - `transcribe`      — Apple Speech framework (`SFSpeechRecognizer`) with
///                       on-device recognition required, so audio never leaves
///                       the phone.
/// - `extractProfile`  — Apple Foundation Models framework (the on-device
///                       Apple Intelligence LLM). See `ProfileExtractor.swift`.
/// - `getInfo`         — capability report for the UI header badges.
@objc(InterviewNativePlugin)
public class InterviewNativePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "InterviewNativePlugin"
    public let jsName = "InterviewNative"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getInfo", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "transcribe", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "extractProfile", returnType: CAPPluginReturnPromise)
    ]

    // MARK: - getInfo

    @objc func getInfo(_ call: CAPPluginCall) {
        let recognizer = SFSpeechRecognizer(locale: Locale.current)
            ?? SFSpeechRecognizer(locale: Locale(identifier: "en-US"))
        let speechAvailable = recognizer?.supportsOnDeviceRecognition ?? false

        let profile = ProfileExtractor.availability()
        call.resolve([
            "platform": "ios",
            "speechAvailable": speechAvailable,
            "profileAvailable": profile.available,
            "profileStatus": profile.status,
            "profileModel": profile.model as Any
        ])
    }

    // MARK: - transcribe

    @objc func transcribe(_ call: CAPPluginCall) {
        guard let path = call.getString("path") else {
            call.reject("Missing 'path' to the audio file.")
            return
        }
        let url: URL
        if path.hasPrefix("file://"), let u = URL(string: path) {
            url = u
        } else {
            url = URL(fileURLWithPath: path)
        }
        guard FileManager.default.fileExists(atPath: url.path) else {
            call.reject("Audio file not found at \(url.path)")
            return
        }

        SFSpeechRecognizer.requestAuthorization { [weak self] status in
            guard status == .authorized else {
                call.reject("Speech recognition permission was not granted. Enable it in Settings.")
                return
            }
            self?.runRecognition(url: url, localeId: call.getString("locale"), call: call)
        }
    }

    private func runRecognition(url: URL, localeId: String?, call: CAPPluginCall) {
        let locale = localeId.map(Locale.init(identifier:)) ?? Locale.current
        guard let recognizer = SFSpeechRecognizer(locale: locale)
            ?? SFSpeechRecognizer(locale: Locale(identifier: "en-US")) else {
            call.reject("Speech recognition is not supported for this locale.")
            return
        }
        // Local-first promise: never fall back to Apple's servers.
        guard recognizer.supportsOnDeviceRecognition else {
            call.reject("On-device speech recognition is not available on this device/locale.")
            return
        }

        let request = SFSpeechURLRecognitionRequest(url: url)
        request.requiresOnDeviceRecognition = true
        request.shouldReportPartialResults = false
        if #available(iOS 16.0, *) {
            request.addsPunctuation = true
        }

        recognizer.recognitionTask(with: request) { result, error in
            if let error = error {
                call.reject("Transcription failed: \(error.localizedDescription)")
                return
            }
            guard let result = result, result.isFinal else { return }

            let segments = Self.groupIntoSegments(result.bestTranscription)
            call.resolve([
                "language": locale.identifier,
                "segments": segments
            ])
        }
    }

    /// The Speech framework returns word-level timing but no diarization.
    /// Group words into utterance segments, splitting on pauses, so the
    /// transcript UI gets tappable, timestamped chunks. All segments are
    /// attributed to "Speaker 1"; the user reassigns/renames speakers in the UI.
    private static func groupIntoSegments(_ transcription: SFTranscription) -> [[String: Any]] {
        var out: [[String: Any]] = []
        var words: [String] = []
        var segStart: TimeInterval = 0
        var segEnd: TimeInterval = 0

        func flush() {
            guard !words.isEmpty else { return }
            out.append([
                "speaker": "Speaker 1",
                "start": segStart,
                "end": segEnd,
                "text": words.joined(separator: " ")
            ])
            words = []
        }

        for s in transcription.segments {
            let start = s.timestamp
            let end = s.timestamp + s.duration
            let pause = start - segEnd
            if !words.isEmpty && (pause > 0.9 || words.count >= 60) {
                flush()
            }
            if words.isEmpty { segStart = start }
            words.append(s.substring)
            segEnd = end
        }
        flush()

        if out.isEmpty {
            out.append([
                "speaker": "Speaker 1",
                "start": 0,
                "end": 0,
                "text": transcription.formattedString
            ])
        }
        return out
    }

    // MARK: - extractProfile

    @objc func extractProfile(_ call: CAPPluginCall) {
        guard let transcript = call.getString("transcript"), !transcript.isEmpty else {
            call.reject("Missing 'transcript'.")
            return
        }
        let applicantRole = call.getString("applicantRole") ?? "the interviewee"

        ProfileExtractor.extract(transcript: transcript, applicantRole: applicantRole) { result in
            switch result {
            case .success(let extraction):
                call.resolve([
                    "profile": extraction.profile,
                    "model": extraction.model
                ])
            case .failure(let error):
                call.reject(error.localizedDescription)
            }
        }
    }
}
