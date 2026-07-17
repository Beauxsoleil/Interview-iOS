// Local, on-device data store.
//
// Replaces the original FastAPI + SQLite backend. Everything lives on the
// phone: the database is a JSON document in the app's private Data directory,
// and audio files sit next to it. Nothing ever leaves the device — including
// AI profile extraction, which runs on Apple's on-device foundation model.
//
// The exported `api` mirrors the original REST client (src/lib/api.js) so the
// UI components port over with minimal changes. Background jobs from the old
// thread-pool runner become async functions that mutate job state and notify
// subscribers.

import { Capacitor } from "@capacitor/core";
import { Directory, Encoding, Filesystem } from "@capacitor/filesystem";
import { InterviewNative } from "./native.js";

const NATIVE = Capacitor.isNativePlatform();
const DB_FILE = "interview-db.json";
const AUDIO_DIR = "audio";

export const STATUSES = ["Pending Review", "Priority", "Approved", "Rejected"];

// ---------------------------------------------------------------------------
// Persistence
// ---------------------------------------------------------------------------

let db = null;
let loadPromise = null;

function emptyDb() {
  return { seq: 1, applicants: [], labels: [], interviews: [] };
}

async function loadDb() {
  if (db) return db;
  if (!loadPromise) {
    loadPromise = (async () => {
      try {
        if (NATIVE) {
          const res = await Filesystem.readFile({
            path: DB_FILE,
            directory: Directory.Data,
            encoding: Encoding.UTF8,
          });
          db = JSON.parse(res.data);
        } else {
          const raw = localStorage.getItem(DB_FILE);
          db = raw ? JSON.parse(raw) : emptyDb();
        }
      } catch {
        db = emptyDb();
      }
      return db;
    })();
  }
  return loadPromise;
}

let saveTimer = null;
function save() {
  // Debounced write-behind; job progress updates come in bursts.
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    const data = JSON.stringify(db);
    try {
      if (NATIVE) {
        await Filesystem.writeFile({
          path: DB_FILE,
          data,
          directory: Directory.Data,
          encoding: Encoding.UTF8,
        });
      } else {
        localStorage.setItem(DB_FILE, data);
      }
    } catch (e) {
      console.error("Failed to persist database:", e);
    }
  }, 150);
}

// ---------------------------------------------------------------------------
// Change notification (replaces HTTP polling)
// ---------------------------------------------------------------------------

const listeners = new Set();

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function notify() {
  save();
  for (const fn of listeners) fn();
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const nowIso = () => new Date().toISOString();

function nextId() {
  return db.seq++;
}

function getInterviewOrThrow(id) {
  const iv = db.interviews.find((i) => i.id === Number(id));
  if (!iv) throw new Error("Interview not found");
  return iv;
}

function labelsFor(iv) {
  return iv.label_ids
    .map((id) => db.labels.find((l) => l.id === id))
    .filter(Boolean);
}

function toSummary(iv) {
  const applicant = db.applicants.find((a) => a.id === iv.applicant_id);
  return {
    id: iv.id,
    applicant_id: iv.applicant_id,
    applicant_name: applicant?.name || "Unknown",
    title: iv.title,
    interview_date: iv.interview_date,
    status: iv.status,
    labels: labelsFor(iv),
    has_transcript: !!iv.transcript,
    has_profile: !!iv.profile,
    latest_job: iv.latest_job,
    created_at: iv.created_at,
  };
}

function toDetail(iv) {
  return {
    ...toSummary(iv),
    audio_filename: iv.audio_filename,
    transcript: iv.transcript,
    profile: iv.profile,
  };
}

// Rebuild the labeled plain-text transcript from segments + speaker labels.
function transcriptText(transcript) {
  const labelFor = (raw) => transcript.speaker_labels?.[raw] || raw;
  return transcript.segments
    .map((s) => `${labelFor(s.speaker)}: ${s.text}`)
    .join("\n");
}

// ---------------------------------------------------------------------------
// Audio storage
// ---------------------------------------------------------------------------

// Web fallback: keep blobs in memory (dev preview only — not persisted).
const webAudio = new Map();

// iOS moves the app container between updates, so the DB stores paths
// RELATIVE to Directory.Data and we resolve the absolute file:// URI lazily.
let dataDirUri = null;
async function resolveUri(relPath) {
  if (!NATIVE) return relPath;
  if (!dataDirUri) {
    const res = await Filesystem.getUri({ path: "", directory: Directory.Data });
    dataDirUri = res.uri.replace(/\/+$/, "");
  }
  return `${dataDirUri}/${relPath}`;
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => resolve(String(reader.result).split(",", 2)[1]);
    reader.readAsDataURL(blob);
  });
}

async function saveAudio(interviewId, file) {
  const safeName = (file.name || `recording-${interviewId}.m4a`).replace(
    /[^\w.\-]+/g,
    "_",
  );
  if (!NATIVE) {
    webAudio.set(interviewId, URL.createObjectURL(file));
    return { filename: safeName, path: `web://${interviewId}` };
  }
  const path = `${AUDIO_DIR}/${interviewId}-${safeName}`;
  await Filesystem.writeFile({
    path,
    data: await blobToBase64(file),
    directory: Directory.Data,
    recursive: true,
  });
  return { filename: safeName, path };
}

async function deleteAudio(iv) {
  if (!iv.audio_path) return;
  if (!NATIVE) {
    const url = webAudio.get(iv.id);
    if (url) URL.revokeObjectURL(url);
    webAudio.delete(iv.id);
    return;
  }
  try {
    await Filesystem.deleteFile({ path: iv.audio_path, directory: Directory.Data });
  } catch {
    /* already gone */
  }
}

// Async: needs the resolved container URI on native.
export async function audioUrl(iv) {
  if (!iv?.audio_path) return null;
  if (!NATIVE) return webAudio.get(Number(iv.id)) || null;
  return Capacitor.convertFileSrc(await resolveUri(iv.audio_path));
}

// ---------------------------------------------------------------------------
// Jobs (replaces the backend thread-pool runner)
// ---------------------------------------------------------------------------

function setJob(iv, patch) {
  iv.latest_job = {
    ...iv.latest_job,
    updated_at: nowIso(),
    ...patch,
  };
  iv.updated_at = nowIso();
  notify();
}

async function runTranscriptionJob(interviewId) {
  const iv = getInterviewOrThrow(interviewId);
  setJob(iv, {
    id: nextId(),
    kind: "transcribe",
    state: "running",
    progress: 10,
    stage: "Preparing audio",
    error: null,
    created_at: nowIso(),
  });
  try {
    setJob(iv, { progress: 30, stage: "Transcribing on-device" });
    const result = await InterviewNative.transcribe({
      path: await resolveUri(iv.audio_path),
    });
    setJob(iv, { progress: 85, stage: "Merging transcript" });

    const segments = result.segments || [];
    const transcript = {
      id: nextId(),
      language: result.language || null,
      segments,
      speaker_labels: iv.transcript?.speaker_labels || {},
      applicant_speaker: iv.transcript?.applicant_speaker || null,
      created_at: nowIso(),
    };
    transcript.text = transcriptText(transcript);
    iv.transcript = transcript;
    setJob(iv, { state: "done", progress: 100, stage: "Done" });
  } catch (e) {
    setJob(iv, { state: "error", stage: "Transcription failed", error: e.message });
  }
}

async function runProfileJob(interviewId) {
  const iv = getInterviewOrThrow(interviewId);
  if (!iv.transcript) throw new Error("Transcript required before extracting a profile.");
  setJob(iv, {
    id: nextId(),
    kind: "profile",
    state: "running",
    progress: 20,
    stage: "Extracting profile (Apple Intelligence, on-device)",
    error: null,
    created_at: nowIso(),
  });
  try {
    const t = iv.transcript;
    const applicantRole = t.applicant_speaker
      ? t.speaker_labels?.[t.applicant_speaker] || t.applicant_speaker
      : "the interviewee (speaker not explicitly marked)";
    const result = await InterviewNative.extractProfile({
      transcript: t.text,
      applicantRole,
    });
    iv.profile = {
      id: nextId(),
      data: result.profile,
      model: result.model || "apple-on-device",
      created_at: nowIso(),
    };
    setJob(iv, { state: "done", progress: 100, stage: "Done" });
  } catch (e) {
    setJob(iv, { state: "error", stage: "Profile extraction failed", error: e.message });
  }
}

// ---------------------------------------------------------------------------
// Public API (mirrors the original REST client)
// ---------------------------------------------------------------------------

export const api = {
  meta: async () => {
    await loadDb();
    return { statuses: STATUSES };
  },

  // Applicants
  listApplicants: async () => {
    await loadDb();
    return db.applicants
      .map((a) => ({
        ...a,
        interview_count: db.interviews.filter((i) => i.applicant_id === a.id).length,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  },

  // Labels
  listLabels: async () => {
    await loadDb();
    return [...db.labels].sort((a, b) => a.name.localeCompare(b.name));
  },
  createLabel: async ({ name, color = "#64748b" }) => {
    await loadDb();
    const existing = db.labels.find(
      (l) => l.name.toLowerCase() === name.toLowerCase(),
    );
    if (existing) return existing;
    const label = { id: nextId(), name, color, created_at: nowIso() };
    db.labels.push(label);
    notify();
    return label;
  },
  deleteLabel: async (id) => {
    await loadDb();
    db.labels = db.labels.filter((l) => l.id !== Number(id));
    for (const iv of db.interviews) {
      iv.label_ids = iv.label_ids.filter((x) => x !== Number(id));
    }
    notify();
  },

  // Interviews
  listInterviews: async (params = {}) => {
    await loadDb();
    let rows = db.interviews.map(toSummary);

    if (params.applicant_id) {
      rows = rows.filter((r) => r.applicant_id === Number(params.applicant_id));
    }
    if (params.status) rows = rows.filter((r) => r.status === params.status);
    if (params.label_id) {
      const lid = Number(params.label_id);
      rows = rows.filter((r) => r.labels.some((l) => l.id === lid));
    }
    if (params.q) {
      const q = params.q.toLowerCase();
      rows = rows.filter((r) => {
        const iv = db.interviews.find((i) => i.id === r.id);
        return (
          r.applicant_name.toLowerCase().includes(q) ||
          (r.title || "").toLowerCase().includes(q) ||
          (iv.transcript?.text || "").toLowerCase().includes(q) ||
          (iv.profile ? JSON.stringify(iv.profile.data).toLowerCase() : "").includes(q)
        );
      });
    }

    const dir = params.order === "asc" ? 1 : -1;
    const keyFns = {
      date: (r) => r.interview_date,
      applicant: (r) => r.applicant_name.toLowerCase(),
      status: (r) => r.status,
      created: (r) => r.created_at,
    };
    const key = keyFns[params.sort] || keyFns.date;
    rows.sort((a, b) => (key(a) < key(b) ? -dir : key(a) > key(b) ? dir : 0));
    return rows;
  },

  getInterview: async (id) => {
    await loadDb();
    return toDetail(getInterviewOrThrow(id));
  },

  createInterview: async ({ applicantName, title, interviewDate, file }) => {
    await loadDb();
    let applicant = db.applicants.find(
      (a) => a.name.toLowerCase() === applicantName.toLowerCase(),
    );
    if (!applicant) {
      applicant = { id: nextId(), name: applicantName, notes: null, created_at: nowIso() };
      db.applicants.push(applicant);
    }
    const iv = {
      id: nextId(),
      applicant_id: applicant.id,
      title: title || null,
      interview_date: interviewDate || nowIso(),
      status: "Pending Review",
      label_ids: [],
      audio_filename: null,
      audio_path: null,
      transcript: null,
      profile: null,
      latest_job: null,
      created_at: nowIso(),
      updated_at: nowIso(),
    };
    db.interviews.push(iv);

    const audio = await saveAudio(iv.id, file);
    iv.audio_filename = audio.filename;
    iv.audio_path = audio.path;
    notify();

    runTranscriptionJob(iv.id); // fire-and-forget, like the old job queue
    return toDetail(iv);
  },

  updateInterview: async (id, patch) => {
    await loadDb();
    const iv = getInterviewOrThrow(id);
    if (patch.title !== undefined) iv.title = patch.title;
    if (patch.status !== undefined) iv.status = patch.status;
    if (patch.interview_date !== undefined) iv.interview_date = patch.interview_date;
    if (patch.label_ids !== undefined) iv.label_ids = patch.label_ids.map(Number);
    iv.updated_at = nowIso();
    notify();
    return toDetail(iv);
  },

  deleteInterview: async (id) => {
    await loadDb();
    const iv = getInterviewOrThrow(id);
    await deleteAudio(iv);
    db.interviews = db.interviews.filter((i) => i.id !== iv.id);
    notify();
  },

  updateSpeakers: async (id, { speaker_labels, applicant_speaker }) => {
    await loadDb();
    const iv = getInterviewOrThrow(id);
    if (!iv.transcript) throw new Error("No transcript yet.");
    if (speaker_labels) {
      const cleaned = {};
      for (const [k, v] of Object.entries(speaker_labels)) {
        const val = (v || "").trim();
        if (val) cleaned[k] = val;
      }
      iv.transcript.speaker_labels = cleaned;
    }
    if (applicant_speaker !== undefined) {
      iv.transcript.applicant_speaker = applicant_speaker;
    }
    iv.transcript.text = transcriptText(iv.transcript);
    iv.updated_at = nowIso();
    notify();
    return toDetail(iv);
  },

  reprocess: async (id) => {
    await loadDb();
    getInterviewOrThrow(id);
    runTranscriptionJob(Number(id));
  },

  extractProfile: async (id) => {
    await loadDb();
    getInterviewOrThrow(id);
    runProfileJob(Number(id));
  },

  audioUrl: (iv) => audioUrl(iv),
};
