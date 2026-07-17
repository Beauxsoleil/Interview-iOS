import { useEffect, useState } from "react";
import { Link, Outlet } from "react-router-dom";
import { pipelineInfo } from "./lib/native.js";

export default function App() {
  const [info, setInfo] = useState(null);

  useEffect(() => {
    pipelineInfo().then(setInfo).catch(() => {});
  }, []);

  return (
    <div className="min-h-screen">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-2 px-4 py-3">
          <Link to="/" className="flex items-center gap-2">
            <span className="text-lg font-semibold tracking-tight">
              Interview Profiling
            </span>
            <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-500">
              on-device
            </span>
          </Link>
          {info && <PipelineStatus info={info} />}
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-4 py-5 pb-10">
        <Outlet />
      </main>
    </div>
  );
}

function PipelineStatus({ info }) {
  return (
    <div className="flex items-center gap-2 text-xs">
      <Badge
        ok={info.speechAvailable}
        okText="speech: on-device"
        offText="speech: unavailable"
        title={
          info.speechAvailable
            ? "Transcription runs on this iPhone via the Apple Speech framework."
            : "On-device speech recognition unavailable — the stub transcript is used."
        }
      />
      <Badge
        ok={info.profileAvailable}
        okText="AI profile: Apple Intelligence"
        offText="AI profile: off"
        title={
          info.profileAvailable
            ? `Profile extraction runs on-device via ${info.profileModel || "the Apple foundation model"}.`
            : info.profileStatus ||
              "Apple Intelligence is not available on this device."
        }
      />
    </div>
  );
}

function Badge({ ok, okText, offText, title }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 ${
        ok ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"
      }`}
      title={title}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${ok ? "bg-emerald-500" : "bg-amber-500"}`}
      />
      {ok ? okText : offText}
    </span>
  );
}
