import type { CreateModelResponse } from "@/lib/types";
import { LIMITS } from "@/lib/server/config";
import { getDb } from "@/lib/server/db";
import { ApiFailure, MESSAGES } from "@/lib/server/errors";
import { UnreadableImageError, forOpenAI, modelRel, normaliseUpload, writeData } from "@/lib/server/files";
import { handle, json } from "@/lib/server/http";
import { newId } from "@/lib/server/ids";
import { checkPersonPhoto } from "@/lib/server/openai";
import { getModel, modelPhoto } from "@/lib/server/runs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// multipart/form-data adds a few hundred bytes around the file; anything far above the
// 10 MB file limit is refused before the body is read.
const MAX_BODY_BYTES = LIMITS.maxUploadBytes + 1024 * 1024;

// POST /api/models: stores a visitor's reference photo after consent. Converts it to JPEG at
// most 1600 px (metadata stripped), then asks OpenAI whether it shows exactly one adult,
// facing the camera, head to hips in frame. The photo is written only after it passes, so a
// rejected photo never stays on disk. Clothsy is not called here.
export async function POST(req: Request) {
  return handle(req, async (visitor) => {
    const length = Number(req.headers.get("content-length") || "0");
    if (length > MAX_BODY_BYTES) throw new ApiFailure(413, "file_too_large", MESSAGES.fileTooLarge);

    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      throw new ApiFailure(400, "bad_request", MESSAGES.addPhoto);
    }
    if (form.get("consent") !== "true") throw new ApiFailure(400, "consent_required", MESSAGES.consentRequired);
    const file = form.get("file");
    if (!file || typeof file === "string" || file.size === 0) throw new ApiFailure(400, "bad_request", MESSAGES.addPhoto);
    if (file.size > LIMITS.maxUploadBytes) throw new ApiFailure(413, "file_too_large", MESSAGES.fileTooLarge);

    let jpeg: Buffer;
    try {
      jpeg = await normaliseUpload(Buffer.from(await file.arrayBuffer()));
    } catch (err) {
      if (err instanceof UnreadableImageError) throw new ApiFailure(415, "unsupported_image", MESSAGES.unsupportedImage);
      throw err;
    }

    // OpenAIFailedError (two failed calls) falls through to the 500 server_error body.
    const check = await checkPersonPhoto(await forOpenAI(jpeg));
    if (!check.onePerson || !check.looksAdult || !check.facingCamera || !check.headToHipsVisible)
      throw new ApiFailure(422, "photo_rejected", MESSAGES.photoRejected);

    const id = newId("mdl_");
    const now = new Date();
    const rel = modelRel(id);
    writeData(rel, jpeg);
    getDb()
      .prepare(
        `INSERT INTO models (id, kind, file, visitor_id, consent_at, created_at, expires_at)
         VALUES (?, 'visitor', ?, ?, ?, ?, ?)`,
      )
      .run(id, rel, visitor.id, now.toISOString(), now.toISOString(), new Date(now.getTime() + LIMITS.visitorPhotoTtlMs).toISOString());
    const body: CreateModelResponse = { model: modelPhoto(getModel(id)!) };
    return json(body, 201);
  });
}
