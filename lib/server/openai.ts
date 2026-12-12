import "server-only";
import OpenAI from "openai";
import { z } from "zod";
import type { AttributeName, CheckAttribute, GarmentCategory, ImageKind } from "@/lib/types";
import { config } from "./config";
import { normaliseAttributes } from "./verdict";

// The only module that calls the OpenAI Responses API: the photo check, the pick and the
// result check (ARCH.md ## External services). 60 s timeout per call, 1 retry, strict JSON.

export class OpenAIFailedError extends Error {}

const KINDS: ImageKind[] = ["on_model", "ghost_mannequin", "hanger", "flat_lay", "close_up", "lifestyle"];
const CATEGORIES: GarmentCategory[] = ["top", "bottom", "dress", "outerwear"];
const ATTRIBUTES: AttributeName[] = ["colour", "pattern", "neckline", "sleeves", "length", "details"];

let client: OpenAI | null = null;
function openai(): OpenAI {
  if (!client) client = new OpenAI({ timeout: 60_000, maxRetries: 0 });
  return client;
}

export function jpegDataUrl(jpeg: Buffer): string {
  return `data:image/jpeg;base64,${jpeg.toString("base64")}`;
}

type Content =
  | { type: "input_text"; text: string }
  | { type: "input_image"; image_url: string; detail: "high" | "low" | "auto" };

async function callJson<T>(name: string, schema: Record<string, unknown>, parser: z.ZodType<T>, content: Content[]): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await openai().responses.create({
        model: config.openaiModel(),
        reasoning: { effort: "low" },
        input: [{ role: "user", content }],
        text: { format: { type: "json_schema", name, strict: true, schema } },
      } as Parameters<OpenAI["responses"]["create"]>[0]);
      const text = (res as { output_text?: string }).output_text;
      if (!text) throw new Error("empty model output");
      return parser.parse(JSON.parse(text));
    } catch (err) {
      lastError = err;
    }
  }
  throw new OpenAIFailedError(`OpenAI ${name} failed twice: ${lastError instanceof Error ? lastError.message : String(lastError)}`);
}

/* ---------- reference photo check (POST /api/models) ---------- */

export interface PersonCheck {
  onePerson: boolean;
  looksAdult: boolean;
  facingCamera: boolean;
  headToHipsVisible: boolean;
}

const personSchema = {
  type: "object",
  additionalProperties: false,
  required: ["onePerson", "looksAdult", "facingCamera", "headToHipsVisible"],
  properties: {
    onePerson: { type: "boolean", description: "Exactly one person is visible in the photo." },
    looksAdult: { type: "boolean", description: "The person looks 18 or older." },
    facingCamera: { type: "boolean", description: "The person's body faces the camera (front view)." },
    headToHipsVisible: { type: "boolean", description: "The head and the body down to at least the hips are inside the frame." },
  },
};

const personParser = z.object({
  onePerson: z.boolean(),
  looksAdult: z.boolean(),
  facingCamera: z.boolean(),
  headToHipsVisible: z.boolean(),
});

export async function checkPersonPhoto(jpeg1024: Buffer): Promise<PersonCheck> {
  return callJson("person_photo_check", personSchema, personParser, [
    {
      type: "input_text",
      text:
        "This photo will be the reference model for virtual try-on of clothes. Check it and answer each field. " +
        "If there is no person, every field is false.",
    },
    { type: "input_image", image_url: jpegDataUrl(jpeg1024), detail: "low" },
  ]);
}

/* ---------- photo pick (queue step 1) ---------- */

export interface PickPhotoLabel {
  index: number;
  kind: ImageKind;
  plainBackground: boolean;
  singleGarment: boolean;
  wholeGarmentVisible: boolean;
}

export interface PickOutput {
  photos: PickPhotoLabel[];
  rankedIndexes: number[];
  category: GarmentCategory;
  tryonTitle: string;
}

const pickSchema = {
  type: "object",
  additionalProperties: false,
  required: ["photos", "rankedIndexes", "category", "tryonTitle"],
  properties: {
    photos: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["index", "kind", "plainBackground", "singleGarment", "wholeGarmentVisible"],
        properties: {
          index: { type: "integer", description: "Index of the photo, as given before it." },
          kind: {
            type: "string",
            enum: KINDS,
            description:
              "on_model: worn by a person. ghost_mannequin: shaped as if worn, no visible body. hanger: on a hanger. " +
              "flat_lay: laid flat, seen from above. close_up: tight crop of fabric or a detail. lifestyle: styled scene where the room or props dominate.",
          },
          plainBackground: { type: "boolean", description: "The background is a plain, even colour." },
          singleGarment: { type: "boolean", description: "Only this one garment is the subject (other worn clothes are plain and secondary)." },
          wholeGarmentVisible: { type: "boolean", description: "The whole garment is in the frame, nothing important cropped or hidden." },
        },
      },
    },
    rankedIndexes: {
      type: "array",
      items: { type: "integer" },
      description: "Indexes of the photos best for virtual try-on, best first.",
    },
    category: { type: "string", enum: CATEGORIES },
    tryonTitle: {
      type: "string",
      description:
        "Plain garment title for the try-on service, at most 120 characters: colour, pattern, material when visible, and garment type. " +
        "Example: Navy and white striped cotton long-sleeve shirt. No brand or marketing words.",
    },
  },
};

const pickParser = z.object({
  photos: z.array(
    z.object({
      index: z.number().int(),
      kind: z.enum(KINDS as [ImageKind, ...ImageKind[]]),
      plainBackground: z.boolean(),
      singleGarment: z.boolean(),
      wholeGarmentVisible: z.boolean(),
    }),
  ),
  rankedIndexes: z.array(z.number().int()),
  category: z.enum(CATEGORIES as [GarmentCategory, ...GarmentCategory[]]),
  tryonTitle: z.string(),
});

export async function pickPhotos(productName: string, photos: Buffer[]): Promise<PickOutput> {
  const content: Content[] = [
    {
      type: "input_text",
      text:
        `These are the store photos of one product, "${productName}". A virtual try-on service will put the garment on a person, ` +
        "and it works best with a clean product shot or a model photo on a plain background that shows the whole garment. " +
        "Label every photo, rank the usable ones for try-on, give the garment category and write a plain try-on title.",
    },
  ];
  photos.forEach((jpeg, index) => {
    content.push({ type: "input_text", text: `Photo index ${index}:` });
    content.push({ type: "input_image", image_url: jpegDataUrl(jpeg), detail: "high" });
  });
  return callJson("photo_pick", pickSchema, pickParser, content);
}

/* ---------- result check (queue step 3) ---------- */

export interface ResultCheck {
  attributes: CheckAttribute[];
  reason: string;
}

const checkSchema = {
  type: "object",
  additionalProperties: false,
  required: ["attributes", "reason"],
  properties: {
    attributes: {
      type: "array",
      description: "Exactly one entry for each of colour, pattern, neckline, sleeves, length, details.",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "status", "note"],
        properties: {
          name: { type: "string", enum: ATTRIBUTES },
          status: {
            type: "string",
            enum: ["match", "mismatch", "unclear"],
            description: "match: the result keeps it. mismatch: the result changed it. unclear: it cannot be seen in the result.",
          },
          note: { type: "string", description: "At most 60 characters, plain words, for example: Stripes missing, the shirt is plain navy" },
        },
      },
    },
    reason: {
      type: "string",
      description: "At most 90 characters naming the biggest change, for example: Stripes came out as a plain navy shirt. Empty when nothing changed.",
    },
  },
};

const checkParser = z.object({
  attributes: z.array(
    z.object({
      name: z.enum(ATTRIBUTES as [AttributeName, ...AttributeName[]]),
      status: z.enum(["match", "mismatch", "unclear"]),
      note: z.string(),
    }),
  ),
  reason: z.string(),
});

export async function checkResult(garment: Buffer, person: Buffer, result: Buffer): Promise<ResultCheck> {
  const out = await callJson("tryon_check", checkSchema, checkParser, [
    {
      type: "input_text",
      text:
        "A virtual try-on service put a store's garment on a person. Image 1 is the store's garment photo, image 2 is the person before, " +
        "image 3 is the try-on result. Compare the garment in image 3 with image 1 only (ignore the face, the body and the background), " +
        "attribute by attribute: colour, pattern (stripes, dots, checks, prints, graphics and where they sit), neckline, sleeves, length, details (buttons, pockets, belts, hems, sheer layers).",
    },
    { type: "input_text", text: "Image 1, garment photo:" },
    { type: "input_image", image_url: jpegDataUrl(garment), detail: "high" },
    { type: "input_text", text: "Image 2, person before:" },
    { type: "input_image", image_url: jpegDataUrl(person), detail: "low" },
    { type: "input_text", text: "Image 3, try-on result:" },
    { type: "input_image", image_url: jpegDataUrl(result), detail: "high" },
  ]);
  return { attributes: normaliseAttributes(out.attributes), reason: out.reason };
}
