// Called by the python backend: node transcribe.mjs <audio file>
// Prints {"text": "...", "segments": [{text, start, end}]} as json on stdout.
// We do this in node because the Vercel "ai" sdk gives us segment timestamps easily.
import { readFile } from "node:fs/promises";
import { experimental_transcribe as transcribe, gateway } from "ai";

const audioPath = process.argv[2];
if (!audioPath) throw new Error("Pass an audio file path.");
if (!process.env.AI_GATEWAY_API_KEY && !process.env.VERCEL_OIDC_TOKEN) {
  throw new Error("Set AI_GATEWAY_API_KEY in the project .env before processing media.");
}

const result = await transcribe({
  model: gateway.transcriptionModel(process.env.AI_GATEWAY_TRANSCRIPTION_MODEL || "openai/whisper-1"),
  audio: await readFile(audioPath),
  timestampGranularities: ["segment"],
});

console.log(JSON.stringify({
  text: result.text,
  segments: (result.segments || []).map((segment) => ({
    text: segment.text,
    start: segment.startSecond,
    end: segment.endSecond,
  })),
}));
