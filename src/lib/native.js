// Bridge to the on-device pipeline.
//
// On iOS this talks to the InterviewNative Swift plugin
// (ios/App/App/InterviewNativePlugin.swift):
//   - transcribe()      -> Apple Speech framework (SFSpeechRecognizer,
//                          on-device recognition)
//   - extractProfile()  -> Apple Foundation Models framework (the on-device
//                          Apple Intelligence LLM), structured @Generable output
//   - getInfo()         -> which capabilities this device actually has
//
// In a plain browser (npm run dev) a stub implementation is used so the whole
// flow can be exercised without a device — mirroring the original project's
// stub pipeline backend.

import { registerPlugin } from "@capacitor/core";

export const InterviewNative = registerPlugin("InterviewNative", {
  web: () => import("./nativeWeb.js").then((m) => new m.InterviewNativeWeb()),
});

export async function pipelineInfo() {
  try {
    return await InterviewNative.getInfo();
  } catch (e) {
    return {
      platform: "unknown",
      speechAvailable: false,
      profileAvailable: false,
      profileStatus: `plugin unavailable: ${e.message}`,
      profileModel: null,
    };
  }
}
