// Web (browser) fallback for the InterviewNative plugin.
//
// Ported from the original backend's stub pipeline (backend/app/pipeline/stub.py):
// a deterministic, clearly-synthetic two-speaker interview so the end-to-end
// flow — upload -> job -> transcript -> speaker rename -> profile extraction —
// can be validated in `npm run dev` without an iPhone.

import { WebPlugin } from "@capacitor/core";

const STUB_TURNS = [
  ["Speaker 1", "Hi, thanks for coming in today. Can you start by telling me a bit about yourself?"],
  ["Speaker 2", "Sure. I'm twenty-six years old. I finished my associate's degree in diesel mechanics a couple of years ago and I've been working as a mechanic since then."],
  ["Speaker 1", "Great. Have you served in the military before, or done any prior service?"],
  ["Speaker 2", "Yeah, I did four years in the Army as a wheeled vehicle mechanic. Honorable discharge. That's actually why I'm interested in this role."],
  ["Speaker 1", "Understood. How's your physical health these days?"],
  ["Speaker 2", "Pretty good overall. I had a knee surgery about two years ago but it's fully healed now and I stay active."],
  ["Speaker 1", "Any legal history we should be aware of?"],
  ["Speaker 2", "Nothing serious. I had a speeding ticket last year, that's it. No arrests or anything like that."],
  ["Speaker 1", "Tell me about your family situation."],
  ["Speaker 2", "I'm married and we have two kids, a three-year-old and a baby on the way. My family is a big part of why I want steady work."],
  ["Speaker 1", "Do you have any tattoos, piercings, or brandings?"],
  ["Speaker 2", "I've got a couple of tattoos on my forearm and one on my shoulder. No piercings."],
  ["Speaker 1", "Last question — what are you hoping to get out of this opportunity?"],
  ["Speaker 2", "Honestly, I want stability for my family and a chance to grow. I'm a hard worker and I'd like to eventually move into a lead mechanic role."],
];

// The profile the on-device model would plausibly extract from the stub
// transcript, so the profile card can be exercised in the browser too.
const STUB_PROFILE = {
  age: { value: "26", evidence: "I'm twenty-six years old." },
  physical_health: {
    value: "Good; knee surgery ~2 years ago, fully healed",
    evidence: "I had a knee surgery about two years ago but it's fully healed now and I stay active.",
  },
  prior_service_history: {
    value: "4 years US Army, wheeled vehicle mechanic, honorable discharge",
    evidence: "I did four years in the Army as a wheeled vehicle mechanic. Honorable discharge.",
  },
  legal_history: {
    value: "Speeding ticket last year; no arrests",
    evidence: "I had a speeding ticket last year, that's it. No arrests or anything like that.",
  },
  education_level: {
    value: "Associate's degree in diesel mechanics",
    evidence: "I finished my associate's degree in diesel mechanics a couple of years ago.",
  },
  marital_status: { value: "Married", evidence: "I'm married and we have two kids." },
  number_of_dependents: {
    value: "2 children (third on the way)",
    evidence: "We have two kids, a three-year-old and a baby on the way.",
  },
  tattoos_brandings_piercings: {
    value: "Tattoos on forearm and shoulder; no piercings",
    evidence: "I've got a couple of tattoos on my forearm and one on my shoulder. No piercings.",
  },
  free_text_notes:
    "Wants stability for his family and room to grow; aims to become a lead mechanic. (Stub extraction — run on an iPhone for real on-device AI extraction.)",
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class InterviewNativeWeb extends WebPlugin {
  async getInfo() {
    return {
      platform: "web",
      speechAvailable: false,
      profileAvailable: false,
      profileStatus: "Browser preview — using the stub pipeline.",
      profileModel: "web-stub",
    };
  }

  async transcribe() {
    await sleep(1200); // let the progress UI be visible
    let t = 0;
    const segments = STUB_TURNS.map(([speaker, text]) => {
      const dur = Math.max(2, text.split(/\s+/).length * 0.4);
      const seg = { speaker, start: t, end: t + dur, text };
      t += dur + 0.3;
      return seg;
    });
    return { language: "en (stub)", segments };
  }

  async extractProfile() {
    await sleep(800);
    return { profile: STUB_PROFILE, model: "web-stub" };
  }
}
