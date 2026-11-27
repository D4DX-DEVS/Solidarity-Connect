/**
 * The member's membership card, drawn on a canvas so the preview on screen is the
 * exact file that is downloaded. Credit-card size (85.6 × 54 mm).
 *
 * The artwork (flag, logo, photo frame, president's signature) is the official
 * design, "Membership Card 1.pdf", saved as /member-card-bg.jpg (1011 × 638).
 * The title, field labels, values and photo are drawn here.
 */

export interface MemberCardData {
  name: string;
  district: string;
  area: string;
  /** DD/MM/YYYY, or empty when not on record. */
  dateOfBirth: string;
  /** Not printed on the current design; kept so callers need not change. */
  phone: string;
  photo: Blob | null;
}

export const CARD_MM = { width: 85.6, height: 54 } as const;

// Layout units match the artwork's pixels; the canvas is SCALE times larger.
const W = 1012;
const H = 638;
const SCALE = 2;

const INK = "#231f20";
const FONT = 'Poppins, "Segoe UI", Roboto, "Noto Sans Malayalam", sans-serif';

// The white inside of the photo frame in the artwork (its blue border stays visible).
const PHOTO = { x: 725, y: 106, w: 212, h: 240, r: 34 } as const;

// Text column: left margin of the logo, up to just short of the photo frame.
const LEFT = 54;
const TEXT_RIGHT = PHOTO.x - 36;
// Title cap height lines up with the top of the frame, the last field with its bottom.
const TITLE = { size: 50, baseline: 140 } as const;
// Five rows: 205 + 4 × 35 = 345, so the last baseline still meets the frame bottom (346).
const FIELD = { size: 25, firstBaseline: 205, gap: 35, labelGap: 20 } as const;

type Ctx = CanvasRenderingContext2D;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Could not load ${src}`));
    img.src = src;
  });
}

async function loadBlobImage(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob);
  try {
    return await loadImage(url);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function roundedRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Shrinks the font down to `min` to fit `maxWidth`, then cuts with an ellipsis. */
function fitText(ctx: Ctx, text: string, maxWidth: number, weight: number, size: number, min: number): string {
  let px = size;
  ctx.font = `${weight} ${px}px ${FONT}`;
  while (ctx.measureText(text).width > maxWidth && px > min) {
    px -= 1;
    ctx.font = `${weight} ${px}px ${FONT}`;
  }
  if (ctx.measureText(text).width <= maxWidth) return text;
  let cut = text;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > maxWidth) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}…`;
}

function drawPhoto(ctx: Ctx, photo: HTMLImageElement | null) {
  const { x, y, w, h, r } = PHOTO;
  ctx.save();
  roundedRect(ctx, x, y, w, h, r);
  ctx.clip();
  if (photo) {
    // object-fit: cover, biased up so faces are not cut at the top
    const scale = Math.max(w / photo.naturalWidth, h / photo.naturalHeight);
    const sw = w / scale;
    const sh = h / scale;
    const sx = (photo.naturalWidth - sw) / 2;
    const sy = Math.max(0, (photo.naturalHeight - sh) * 0.3);
    // Transparent PNGs sit on white, not on the artwork behind the frame
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(x, y, w, h);
    ctx.drawImage(photo, sx, sy, sw, sh, x, y, w, h);
  } else {
    drawAvatar(ctx);
  }
  ctx.restore();
}

/**
 * Placeholder for members without a photo: a flat, modern head-and-shoulders
 * figure in the sky blues of the card artwork and its photo frame.
 */
function drawAvatar(ctx: Ctx) {
  const { x, y, w, h } = PHOTO;
  const cx = x + w / 2;

  const bg = ctx.createLinearGradient(0, y, 0, y + h);
  bg.addColorStop(0, "#f2fafd");
  bg.addColorStop(1, "#cde9f5");
  ctx.fillStyle = bg;
  ctx.fillRect(x, y, w, h);

  // Soft light behind the figure
  const halo = ctx.createRadialGradient(cx, y + h * 0.42, 0, cx, y + h * 0.42, w * 0.5);
  halo.addColorStop(0, "rgba(255, 255, 255, 0.9)");
  halo.addColorStop(1, "rgba(255, 255, 255, 0)");
  ctx.fillStyle = halo;
  ctx.fillRect(x, y, w, h);

  const figure = ctx.createLinearGradient(0, y + h * 0.2, 0, y + h);
  figure.addColorStop(0, "#8fcde4");
  figure.addColorStop(1, "#3f97bb");
  ctx.fillStyle = figure;

  // Shoulders: one smooth bust shape with a gentle neckline, running off the bottom
  ctx.beginPath();
  ctx.moveTo(x + w * 0.08, y + h);
  ctx.bezierCurveTo(x + w * 0.08, y + h * 0.8, x + w * 0.24, y + h * 0.67, cx - w * 0.13, y + h * 0.65);
  ctx.quadraticCurveTo(cx, y + h * 0.71, cx + w * 0.13, y + h * 0.65);
  ctx.bezierCurveTo(x + w * 0.76, y + h * 0.67, x + w * 0.92, y + h * 0.8, x + w * 0.92, y + h);
  ctx.closePath();
  ctx.fill();

  // Head, floating just clear of the shoulders
  ctx.beginPath();
  ctx.arc(cx, y + h * 0.4, w * 0.175, 0, Math.PI * 2);
  ctx.fill();
}

function drawFields(ctx: Ctx, rows: ReadonlyArray<readonly [label: string, value: string]>) {
  ctx.fillStyle = INK;
  ctx.font = `400 ${FIELD.size}px ${FONT}`;
  const valueX = LEFT + Math.max(...rows.map(([label]) => ctx.measureText(label).width)) + FIELD.labelGap;
  rows.forEach(([label, value], i) => {
    const y = FIELD.firstBaseline + i * FIELD.gap;
    ctx.font = `400 ${FIELD.size}px ${FONT}`;
    ctx.fillText(label, LEFT, y);
    ctx.fillText(fitText(ctx, value.trim() || "—", TEXT_RIGHT - valueX, 600, FIELD.size, 16), valueX, y);
  });
}

/** "+919747100550" → "+91 97471 00550"; anything else is shown as stored. */
export function formatCardPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  const local = digits.length === 12 && digits.startsWith("91") ? digits.slice(2) : digits.length === 10 ? digits : null;
  return local ? `+91 ${local.slice(0, 5)} ${local.slice(5)}` : phone;
}

export async function renderMemberCard(data: MemberCardData): Promise<HTMLCanvasElement> {
  // Canvas text uses fallback fonts silently if the web font is not loaded yet
  await Promise.all([
    document.fonts?.load(`400 ${FIELD.size}px Poppins`).catch(() => undefined),
    document.fonts?.load(`600 ${FIELD.size}px Poppins`).catch(() => undefined),
    document.fonts?.load(`600 ${FIELD.size}px "Noto Sans Malayalam"`).catch(() => undefined),
    document.fonts?.ready,
  ]);
  const [background, photo] = await Promise.all([
    loadImage("/member-card-bg.jpg"),
    data.photo ? loadBlobImage(data.photo).catch(() => null) : Promise.resolve(null),
  ]);

  const canvas = document.createElement("canvas");
  canvas.width = W * SCALE;
  canvas.height = H * SCALE;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is not supported");
  ctx.scale(SCALE, SCALE);
  ctx.imageSmoothingQuality = "high";

  ctx.drawImage(background, 0, 0, W, H);
  drawPhoto(ctx, photo);

  ctx.fillStyle = INK;
  ctx.font = `600 ${TITLE.size}px ${FONT}`;
  ctx.fillText("MEMBER", LEFT, TITLE.baseline);

  drawFields(ctx, [
    ["Name:", data.name],
    ["Date of Birth:", data.dateOfBirth],
    ["Mobile:", formatCardPhone(data.phone)],
    ["District:", data.district],
    ["Area:", data.area],
  ]);

  return canvas;
}

export function canvasToPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Could not create the image"))), "image/png");
  });
}

export function memberCardFileName(name: string, ext: "png" | "pdf"): string {
  const slug = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "member";
  return `solidarity-member-card-${slug}.${ext}`;
}

export function saveBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Give the browser time to start the download before the URL goes away
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** A one-page PDF the exact size of the card, ready for a print shop. */
export async function memberCardPdf(canvas: HTMLCanvasElement): Promise<Blob> {
  const { default: jsPDF } = await import("jspdf");
  // jsPDF keeps a transparent PNG uncompressed (~10 MB); a JPEG on white is a few hundred KB
  const flat = document.createElement("canvas");
  flat.width = canvas.width;
  flat.height = canvas.height;
  const ctx = flat.getContext("2d");
  if (!ctx) throw new Error("Canvas is not supported");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, flat.width, flat.height);
  ctx.drawImage(canvas, 0, 0);

  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: [CARD_MM.width, CARD_MM.height] });
  doc.addImage(flat.toDataURL("image/jpeg", 0.92), "JPEG", 0, 0, CARD_MM.width, CARD_MM.height);
  return doc.output("blob");
}
