import { useEffect, useRef, useState } from "react";
import { api } from "../lib/store.js";

// New-interview sheet: record with the iPhone microphone, or import an
// existing audio file (the file input opens the iOS Files picker).
export default function UploadModal({ open, onClose, onCreated }) {
  const [applicants, setApplicants] = useState([]);
  const [applicantName, setApplicantName] = useState("");
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [file, setFile] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (open) {
      api.listApplicants().then(setApplicants).catch(() => {});
      setError(null);
    }
  }, [open]);

  if (!open) return null;

  async function submit(e) {
    e.preventDefault();
    setError(null);
    if (!file) return setError("Record or choose an audio file.");
    if (!applicantName.trim()) return setError("Enter an applicant name.");

    setSubmitting(true);
    try {
      const created = await api.createInterview({
        applicantName: applicantName.trim(),
        title: title.trim() || null,
        interviewDate: date ? new Date(date).toISOString() : null,
        file,
      });
      onCreated(created);
      onClose();
      reset();
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  function reset() {
    setApplicantName("");
    setTitle("");
    setFile(null);
  }

  return (
    <div className="fixed inset-0 z-20 flex items-end justify-center bg-black/30 sm:items-center sm:p-4">
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-xl sm:rounded-xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold">New interview</h2>
          <button
            onClick={onClose}
            className="px-2 text-2xl leading-none text-slate-400 active:text-slate-600"
          >
            ×
          </button>
        </div>
        <form onSubmit={submit} className="space-y-4">
          <Field label="Applicant name">
            <input
              list="applicant-options"
              value={applicantName}
              onChange={(e) => setApplicantName(e.target.value)}
              placeholder="e.g. Jane Doe"
              className="input"
            />
            <datalist id="applicant-options">
              {applicants.map((a) => (
                <option key={a.id} value={a.name} />
              ))}
            </datalist>
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Interview date">
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="input"
              />
            </Field>
            <Field label="Title (optional)">
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Screening call"
                className="input"
              />
            </Field>
          </div>

          <Field label="Audio">
            <Recorder onRecorded={setFile} disabled={submitting} />
            <div className="mt-2 flex items-center gap-2">
              <input
                type="file"
                accept=".mp3,.wav,.m4a,audio/*"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
                className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-sm file:font-medium"
              />
            </div>
            {file && (
              <p className="mt-1 text-xs text-emerald-700">
                Ready: {file.name || "recording"} (
                {(file.size / 1024 / 1024).toFixed(1)} MB)
              </p>
            )}
          </Field>

          {error && (
            <div className="rounded-md bg-rose-50 px-3 py-2 text-sm text-rose-700">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="btn-ghost">
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="btn-primary">
              {submitting ? "Saving…" : "Save & transcribe"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// Minimal in-app recorder (MediaRecorder in WKWebView produces audio/mp4,
// which the Speech framework reads fine). Falls back gracefully if mic
// access is denied or MediaRecorder is unsupported.
function Recorder({ onRecorded, disabled }) {
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [err, setErr] = useState(null);
  const recRef = useRef(null);
  const timerRef = useRef(null);

  useEffect(() => () => stop(true), []); // stop on unmount

  async function start() {
    setErr(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setErr("Recording is not supported here — import a file instead.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      const chunks = [];
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const type = rec.mimeType || "audio/mp4";
        const ext = type.includes("webm") ? "webm" : "m4a";
        const blob = new Blob(chunks, { type });
        const f = new File([blob], `recording-${Date.now()}.${ext}`, { type });
        onRecorded(f);
      };
      rec.start();
      recRef.current = rec;
      setRecording(true);
      setElapsed(0);
      timerRef.current = setInterval(() => setElapsed((s) => s + 1), 1000);
    } catch (e) {
      setErr(`Microphone unavailable: ${e.message}`);
    }
  }

  function stop(silent = false) {
    clearInterval(timerRef.current);
    if (recRef.current && recRef.current.state !== "inactive") {
      if (silent) recRef.current.ondataavailable = null;
      recRef.current.stop();
    }
    recRef.current = null;
    setRecording(false);
  }

  const mins = Math.floor(elapsed / 60);
  const secs = String(elapsed % 60).padStart(2, "0");

  return (
    <div>
      <button
        type="button"
        disabled={disabled}
        onClick={() => (recording ? stop() : start())}
        className={
          recording
            ? "w-full rounded-md bg-rose-600 px-3.5 py-2.5 text-sm font-medium text-white"
            : "btn-ghost w-full"
        }
      >
        {recording ? `■ Stop recording (${mins}:${secs})` : "● Record now"}
      </button>
      {err && <p className="mt-1 text-xs text-amber-700">{err}</p>}
    </div>
  );
}

function Field({ label, children }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-slate-700">{label}</span>
      {children}
    </label>
  );
}
