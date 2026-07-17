import Foundation

#if canImport(FoundationModels)
import FoundationModels
#endif

/// Structured applicant-profile extraction on the iPhone's built-in AI model.
///
/// This is the Capacitor-native port of the original backend's
/// `pipeline/profile.py`, which called the Claude API. Here the extraction
/// runs entirely on-device via Apple's Foundation Models framework (the
/// Apple Intelligence system language model) using guided generation
/// (`@Generable`) — the same "extract INTO a schema, never guess" approach:
/// fields the transcript doesn't cover come back as "not mentioned".
///
/// Requires iOS 26+ on an Apple Intelligence–capable device. Everything is
/// gated with `canImport` / `#available` so the app still builds and runs on
/// older setups (profile extraction just reports itself unavailable).
enum ProfileExtractor {

    struct Extraction {
        let profile: [String: Any]
        let model: String
    }

    enum ExtractionError: LocalizedError {
        case unavailable(String)
        case failed(String)

        var errorDescription: String? {
            switch self {
            case .unavailable(let why): return "Apple Intelligence is not available: \(why)"
            case .failed(let why): return "Profile extraction failed: \(why)"
            }
        }
    }

    private static let modelName = "apple-foundation-model (on-device)"

    private static let systemPrompt = """
    You extract a structured profile of the APPLICANT from an interview transcript.

    Rules:
    - Only extract information about the applicant (the speaker identified in the request). \
    Ignore facts that are only about the interviewer.
    - Extract ONLY what the transcript states or clearly implies. If a field is not \
    covered, set its value to exactly "not mentioned". Never guess or infer beyond \
    the evidence.
    - For each field, include a short supporting quote or paraphrase from the \
    transcript as evidence, or an empty string when the field is "not mentioned".
    - freeTextNotes: a concise summary of the applicant's stated goals, \
    motivations, and any other relevant flags. Empty string if nothing notable.
    """

    // The on-device model has a small context window; keep prompts bounded.
    private static let maxTranscriptChars = 12_000

    // MARK: - Availability

    static func availability() -> (available: Bool, status: String, model: String?) {
        #if canImport(FoundationModels)
        if #available(iOS 26.0, *) {
            switch SystemLanguageModel.default.availability {
            case .available:
                return (true, "Apple Intelligence on-device model is ready.", modelName)
            case .unavailable(.deviceNotEligible):
                return (false, "This device does not support Apple Intelligence.", nil)
            case .unavailable(.appleIntelligenceNotEnabled):
                return (false, "Apple Intelligence is turned off. Enable it in Settings.", nil)
            case .unavailable(.modelNotReady):
                return (false, "The Apple Intelligence model is still downloading — try again later.", nil)
            case .unavailable(let other):
                return (false, "Apple Intelligence is unavailable (\(String(describing: other))).", nil)
            }
        } else {
            return (false, "iOS 26 or later is required for on-device AI profile extraction.", nil)
        }
        #else
        return (false, "Built without the FoundationModels SDK (Xcode 26+ required).", nil)
        #endif
    }

    // MARK: - Extraction

    static func extract(
        transcript: String,
        applicantRole: String,
        completion: @escaping (Result<Extraction, ExtractionError>) -> Void
    ) {
        #if canImport(FoundationModels)
        if #available(iOS 26.0, *) {
            let avail = availability()
            guard avail.available else {
                completion(.failure(.unavailable(avail.status)))
                return
            }

            var text = transcript
            if text.count > maxTranscriptChars {
                text = String(text.prefix(maxTranscriptChars)) + "\n[transcript truncated]"
            }
            let prompt = "The applicant is: \(applicantRole)\n\nTranscript:\n\(text)"

            Task {
                do {
                    let session = LanguageModelSession(instructions: systemPrompt)
                    let response = try await session.respond(
                        to: prompt,
                        generating: GenApplicantProfile.self
                    )
                    completion(.success(Extraction(
                        profile: response.content.asDictionary(),
                        model: modelName
                    )))
                } catch let error as LanguageModelSession.GenerationError {
                    completion(.failure(.failed(describe(error))))
                } catch {
                    completion(.failure(.failed(error.localizedDescription)))
                }
            }
        } else {
            completion(.failure(.unavailable("iOS 26 or later is required.")))
        }
        #else
        completion(.failure(.unavailable("Built without the FoundationModels SDK (Xcode 26+ required).")))
        #endif
    }

    #if canImport(FoundationModels)
    @available(iOS 26.0, *)
    private static func describe(_ error: LanguageModelSession.GenerationError) -> String {
        switch error {
        case .exceededContextWindowSize:
            return "The transcript is too long for the on-device model's context window."
        case .guardrailViolation:
            return "The on-device model's safety guardrails declined this transcript."
        case .unsupportedLanguageOrLocale:
            return "The transcript language is not supported by the on-device model."
        default:
            return error.localizedDescription
        }
    }
    #endif
}

// MARK: - Guided-generation schema (mirrors backend/app/schemas.py ApplicantProfile)

#if canImport(FoundationModels)

@available(iOS 26.0, *)
@Generable
struct GenProfileField {
    @Guide(description: "Extracted value, or exactly 'not mentioned' if the transcript does not cover it. Never guess.")
    var value: String

    @Guide(description: "Short quote or paraphrase from the transcript supporting the value, or an empty string when not mentioned.")
    var evidence: String
}

@available(iOS 26.0, *)
@Generable
struct GenApplicantProfile {
    @Guide(description: "The applicant's age.")
    var age: GenProfileField

    @Guide(description: "The applicant's physical health, injuries, surgeries, or fitness.")
    var physicalHealth: GenProfileField

    @Guide(description: "Any prior military or other service history.")
    var priorServiceHistory: GenProfileField

    @Guide(description: "Any legal history: arrests, charges, tickets, or convictions.")
    var legalHistory: GenProfileField

    @Guide(description: "Highest education level or degrees mentioned.")
    var educationLevel: GenProfileField

    @Guide(description: "Marital status.")
    var maritalStatus: GenProfileField

    @Guide(description: "Number of dependents or children.")
    var numberOfDependents: GenProfileField

    @Guide(description: "Tattoos, brandings, or piercings.")
    var tattoosBrandingsPiercings: GenProfileField

    @Guide(description: "Free-text summary: stated goals, motivations, and other relevant flags. Empty string if nothing notable.")
    var freeTextNotes: String
}

@available(iOS 26.0, *)
extension GenProfileField {
    func asDictionary() -> [String: Any] {
        [
            "value": value,
            "evidence": evidence.isEmpty ? NSNull() : evidence
        ]
    }
}

@available(iOS 26.0, *)
extension GenApplicantProfile {
    /// Snake-cased to match the schema the web layer (and original backend) uses.
    func asDictionary() -> [String: Any] {
        [
            "age": age.asDictionary(),
            "physical_health": physicalHealth.asDictionary(),
            "prior_service_history": priorServiceHistory.asDictionary(),
            "legal_history": legalHistory.asDictionary(),
            "education_level": educationLevel.asDictionary(),
            "marital_status": maritalStatus.asDictionary(),
            "number_of_dependents": numberOfDependents.asDictionary(),
            "tattoos_brandings_piercings": tattoosBrandingsPiercings.asDictionary(),
            "free_text_notes": freeTextNotes
        ]
    }
}

#endif
