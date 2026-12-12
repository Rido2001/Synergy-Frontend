// generatePSR.ts — fill the Project Status / Progress Report .docx template in
// the browser and return a Blob, using only the free docxtemplater core.
//
//   const blob = generatePSR(templateBytes, data);   // -> Blob (.docx)
//
// Section bullets keep their brand RAG colours (green / amber / orange / red)
// via the template's own paragraph styles, injected with the raw-XML tag
// ({@tag}). Ported from the reference generator; the customer-logo replacement
// is intentionally omitted — the backend returns no logo, so the template's
// default (Al Rajhi Bank) header logo is kept as-is.

import Docxtemplater from "docxtemplater";
import PizZip from "pizzip";

const WORD_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** RAG status key used by every section bullet. */
export type ReportStatus = "on-track" | "at-risk" | "high-risk" | "off-track";

/** One line inside a report section. `heading: true` renders a bold sub-heading. */
export interface ReportItem {
	text: string;
	status?: ReportStatus;
	heading?: boolean;
}

export interface ReportSections {
	issues: ReportItem[];
	completed_activities: ReportItem[];
	risks: ReportItem[];
	in_progress: ReportItem[];
	upcoming: ReportItem[];
	areas_questions: ReportItem[];
	last_report_issues: ReportItem[];
}

/** A person contact, as returned by helpers.getProjectDetails on the backend. */
export interface Contact {
	id?: string;
	name?: string;
	email?: string;
	mobilePhone?: string;
	officePhone?: string;
}

/** Service-provider company. `logo` is a base64 image (bare or a data: URI). */
export interface Entity {
	name?: string;
	logo?: string;
}

/** Payload shape returned by GET_PROJECT_STATUS_REPORT_DETAILS. */
export interface StatusReportData {
	report_date?: string;
	project_name?: string;
	percent_complete?: string;
	/** Project start / calculated end date, already formatted (e.g. "October 26, 2026"). */
	start_date?: string;
	end_date?: string;
	project_manager?: Contact;
	account_manager?: Contact;
	overall_status?: ReportStatus | "";
	customer?: Entity;
	company?: Entity;
	sections?: Partial<ReportSections>;
}

// status key -> { value colour, paragraph style }
const STATUS: Record<ReportStatus, { label: string; color: string; style: string }> = {
	"on-track": { label: "On Track", color: "0097A9", style: "OnTrack" },
	"at-risk": { label: "At Risk", color: "F0BB44", style: "AtRisk" },
	"high-risk": { label: "High Risk", color: "F8943F", style: "HighRisk" },
	"off-track": { label: "Off Track", color: "F24F4F", style: "OffTrack" },
};

const esc = (s: unknown): string =>
	String(s ?? "")
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");

function bulletPara(text: string, status?: ReportStatus): string {
	const st = STATUS[status ?? "on-track"] ?? STATUS["on-track"];
	return (
		`<w:p><w:pPr><w:pStyle w:val="${st.style}"/>` +
		`<w:spacing w:line="360" w:lineRule="auto"/>` +
		`<w:rPr><w:rFonts w:ascii="TRIAL Rooftop" w:hAnsi="TRIAL Rooftop"/>` +
		`<w:color w:val="13294B"/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr></w:pPr>` +
		`<w:r><w:rPr><w:rFonts w:ascii="TRIAL Rooftop" w:hAnsi="TRIAL Rooftop"/>` +
		`<w:color w:val="13294B"/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr>` +
		`<w:t xml:space="preserve">${esc(text)}</w:t></w:r></w:p>`
	);
}

function headingPara(text: string): string {
	return (
		`<w:p><w:pPr><w:pStyle w:val="OnTrack"/>` +
		`<w:numPr><w:ilvl w:val="0"/><w:numId w:val="0"/></w:numPr>` +
		`<w:spacing w:line="360" w:lineRule="auto"/><w:ind w:left="216" w:hanging="216"/>` +
		`<w:rPr><w:rFonts w:ascii="TRIAL Rooftop" w:hAnsi="TRIAL Rooftop" w:cs="Calibri"/>` +
		`<w:b/><w:bCs/><w:color w:val="13294B"/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr></w:pPr>` +
		`<w:r><w:rPr><w:rFonts w:ascii="TRIAL Rooftop" w:hAnsi="TRIAL Rooftop" w:cs="Calibri"/>` +
		`<w:b/><w:bCs/><w:color w:val="13294B"/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr>` +
		`<w:t xml:space="preserve">${esc(text)}</w:t></w:r></w:p>`
	);
}

function section(items?: ReportItem[] | ReportItem | string | null): string {
	let list: ReportItem[];
	if (items == null) list = [{ text: "N/A" }];
	else if (typeof items === "string") list = [{ text: items }];
	else if (!Array.isArray(items)) list = [items];
	else list = items;
	if (list.length === 0) list = [{ text: "N/A" }];
	return list
		.map((it) => (it.heading ? headingPara(it.text) : bulletPara(it.text, it.status)))
		.join("");
}

function overallStatusBlock(statusKey?: ReportStatus | ""): string {
	// No status chosen: say so, rather than reporting the project On Track
	const st = (statusKey && STATUS[statusKey]) || { label: "Not set", color: "6B7280" };
	const font = `<w:rFonts w:ascii="TRIAL Rooftop" w:hAnsi="TRIAL Rooftop" w:cs="Calibri"/>`;
	return (
		`<w:p><w:pPr><w:pStyle w:val="Subtitle"/><w:rPr>${font}</w:rPr></w:pPr>` +
		`<w:r><w:rPr>${font}<w:color w:val="13294B"/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr>` +
		`<w:t xml:space="preserve">Overall Status: </w:t></w:r>` +
		`<w:r><w:rPr><w:rStyle w:val="Strong"/>${font}` +
		`<w:color w:val="${st.color}"/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr>` +
		`<w:t xml:space="preserve">${esc(st.label)}</w:t></w:r></w:p>`
	);
}

function buildContext(data: StatusReportData): Record<string, string> {
	const s = data.sections || {};
	const pm = data.project_manager || {};
	const am = data.account_manager || {};
	return {
		report_date: data.report_date || "",
		project_name: data.project_name || "",
		// NetSuite returns e.g. "58.0%" - shown as "58%"
		percent_complete: data.percent_complete ? `${Math.round(parseFloat(data.percent_complete))}%` : "",
		start_date: data.start_date || "",
		end_date: data.end_date || "",
		project_manager: pm.name || "",
		customer_name: data?.customer?.name || "",
		overall_status_block: overallStatusBlock(data.overall_status),
		sponsor_name: am.name || "",
		sponsor_office: am.officePhone || "",
		sponsor_mobile: am.mobilePhone || "",
		sponsor_email: am.email || "",
		pm_name: pm.name || "",
		pm_office: pm.officePhone || "",
		pm_mobile: pm.mobilePhone || "",
		pm_email: pm.email || "",
		issues: section(s.issues),
		completed_activities: section(s.completed_activities),
		risks: section(s.risks),
		in_progress: section(s.in_progress),
		upcoming: section(s.upcoming),
		areas_questions: section(s.areas_questions),
		last_report_issues: section(s.last_report_issues),
	};
}

/** Decode a base64 string (the embedded template) into template bytes. */
export function base64ToUint8Array(base64: string): Uint8Array {
	const bin = atob(base64);
	const bytes = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
	return bytes;
}

type Zip = InstanceType<typeof PizZip>;

// The template's contact-block heading ships as "Project Sponsor:"; the data we
// feed it is the account manager, so relabel the visible text. It is plain text
// (not a docxtemplater tag), so this is a safe post-render string replace.
function relabelContactSection(zip: Zip): void {
	const path = "word/document.xml";
	const f = zip.file(path);
	if (!f) return;
	zip.file(path, f.asText().replace("Project Sponsor: ", "Account Manager: "));
}

// The template has no date lines: add "Start Date" / "End Date" under "Project Completion" by copying
// that paragraph (same style) with new {start_date} / {end_date} tags. Must run before rendering.
function addProjectDateLines(zip: Zip): void {
	const path = "word/document.xml";
	const f = zip.file(path);
	if (!f) return;
	const xml = f.asText();
	const para = xml.match(/<w:p [^>]*>(?:(?!<\/w:p>)[\s\S])*?\{percent_complete\}[\s\S]*?<\/w:p>/)?.[0];
	if (!para) return;
	const copy = (label: string, tag: string) =>
		para
			.replace(/ w14:(paraId|textId)="[^"]*"/g, "")
			.replace("Project Completion: ", `${label}: `)
			.replace("{percent_complete}", `{${tag}}`);
	zip.file(path, xml.replace(para, para + copy("Start Date", "start_date") + copy("End Date", "end_date")));
}

// The header ships with the provider name hardcoded as "© Versatile Solutions
// LTD (Versos)". Swap the name for the API's company.name (keeping the © prefix)
// so it reflects the live company. No-op when no name is supplied.
const DEFAULT_COMPANY_NAME = "Versatile Solutions LTD (Versos)";
function renderCompanyName(zip: Zip, name?: string): void {
	if (!name) return;
	const f = zip.file(HEADER_PART);
	if (!f) return;
	zip.file(HEADER_PART, f.asText().split(DEFAULT_COMPANY_NAME).join(esc(name)));
}

// -----------------------------------------------------------------------------
// Header logos. Both arrive from the API as base64 images:
//   • data.company.logo  -> the large header image  (rId1)
//   • data.customer.logo -> the header logo box      (rId2)
// Each is injected by repointing its relationship at fresh media, registering
// the content type, and fitting the image inside the original box (aspect ratio
// preserved). When no customer logo is supplied the rId2 box is reset to blank.
// All parts live in header1.xml / its rels.
// -----------------------------------------------------------------------------
const HEADER_PART = "word/header1.xml";
const HEADER_RELS = "word/_rels/header1.xml.rels";
// Smallest possible fully-transparent GIF (1x1) — used to blank a logo slot.
const TRANSPARENT_GIF_B64 = "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

/**
 * Blank the image behind `relId` so nothing shows (the box space is kept). If the
 * slot already holds a GIF, overwrite it in place; otherwise repoint the
 * relationship at a fresh transparent GIF, drop the old media, and register the
 * gif content type. The drawing's box/extent is left untouched.
 */
function blankLogo(zip: Zip, relId: string): void {
	const relsFile = zip.file(HEADER_RELS);
	if (!relsFile) return;
	const relsText = relsFile.asText();
	const oldTarget = relsText.match(new RegExp(`<Relationship[^>]*Id="${relId}"[^>]*Target="([^"]*)"`))?.[1];
	if (!oldTarget) return;
	const oldPath = `word/${oldTarget.replace(/^\.?\/*/, "")}`;
	const blank = base64ToUint8Array(TRANSPARENT_GIF_B64);

	// already a GIF -> overwrite in place (keeps rels + content type)
	if (/\.gif$/i.test(oldTarget)) {
		zip.file(oldPath, blank);
		return;
	}

	// otherwise repoint to a fresh transparent GIF and drop the old media
	const target = `media/blank_${relId}.gif`;
	zip.file(`word/${target}`, blank);
	zip.file(HEADER_RELS, relsText.replace(
		new RegExp(`(<Relationship[^>]*Id="${relId}"[^>]*Target=")[^"]*(")`),
		`$1${target}$2`,
	));
	if (oldPath !== `word/${target}` && zip.file(oldPath)) zip.remove(oldPath);

	const ctFile = zip.file("[Content_Types].xml");
	if (ctFile) {
		let ct = ctFile.asText();
		if (!/Extension="gif"/i.test(ct)) {
			ct = ct.replace(/<\/Types>/, `<Default Extension="gif" ContentType="image/gif"/></Types>`);
			zip.file("[Content_Types].xml", ct);
		}
	}
}

/** Strip an optional `data:...;base64,` prefix and decode; null if empty/invalid. */
function decodeBase64Image(b64?: string): Uint8Array | null {
	const s = String(b64 || "").replace(/^data:[^;]*;base64,/, "").replace(/\s+/g, "");
	if (!s) return null;
	try {
		return base64ToUint8Array(s);
	} catch {
		return null;
	}
}

/** Sniff image type from magic bytes; defaults to png. */
function sniffImageExt(b: Uint8Array): string {
	if (b[0] === 0x89 && b[1] === 0x50) return "png";
	if (b[0] === 0xff && b[1] === 0xd8) return "jpg";
	if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return "gif";
	return "png";
}
const ctFromExt = (ext: string): string => (ext === "jpg" ? "image/jpeg" : `image/${ext}`);

/** Intrinsic pixel size of a PNG/JPEG/GIF, read from the encoded bytes; null if unknown. */
function imageSize(b: Uint8Array): { w: number; h: number } | null {
	// PNG: IHDR width/height are big-endian at offset 16.
	if (b[0] === 0x89 && b[1] === 0x50) {
		return { w: (b[16] << 24) | (b[17] << 16) | (b[18] << 8) | b[19], h: (b[20] << 24) | (b[21] << 16) | (b[22] << 8) | b[23] };
	}
	// GIF: logical screen width/height are little-endian at offset 6.
	if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) {
		return { w: b[6] | (b[7] << 8), h: b[8] | (b[9] << 8) };
	}
	// JPEG: scan for a Start-Of-Frame marker.
	if (b[0] === 0xff && b[1] === 0xd8) {
		let i = 2;
		while (i + 9 < b.length) {
			if (b[i] !== 0xff) { i++; continue; }
			const m = b[i + 1];
			if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
				return { w: (b[i + 7] << 8) | b[i + 8], h: (b[i + 5] << 8) | b[i + 6] };
			}
			i += 2 + ((b[i + 2] << 8) | b[i + 3]);
		}
	}
	return null;
}

/**
 * Replace the image behind `relId` (in header1.xml) with `bytes`, and best-effort
 * fit it inside the drawing's original box preserving aspect ratio.
 */
function injectLogo(zip: Zip, relId: string, bytes: Uint8Array): void {
	const ext = sniffImageExt(bytes);
	const target = `media/logo_${relId}.${ext}`;

	// repoint the relationship, capturing (and later removing) the old media target
	const relsFile = zip.file(HEADER_RELS);
	if (!relsFile) return;
	const relsText = relsFile.asText();
	const oldTarget = relsText.match(new RegExp(`<Relationship[^>]*Id="${relId}"[^>]*Target="([^"]*)"`))?.[1];
	zip.file(HEADER_RELS, relsText.replace(
		new RegExp(`(<Relationship[^>]*Id="${relId}"[^>]*Target=")[^"]*(")`),
		`$1${target}$2`,
	));

	// write new media; drop the old one
	zip.file(`word/${target}`, bytes);
	if (oldTarget) {
		const oldPath = `word/${oldTarget.replace(/^\.?\/*/, "")}`;
		if (oldPath !== `word/${target}` && zip.file(oldPath)) zip.remove(oldPath);
	}

	// register content type for the extension
	const ctFile = zip.file("[Content_Types].xml");
	if (ctFile) {
		let ct = ctFile.asText();
		if (!new RegExp(`Extension="${ext}"`, "i").test(ct)) {
			ct = ct.replace(/<\/Types>/, `<Default Extension="${ext}" ContentType="${ctFromExt(ext)}"/></Types>`);
			zip.file("[Content_Types].xml", ct);
		}
	}

	// Adjust the drawing: drop any source crop (so the whole logo shows, not a
	// cropped band — the template crops its default header image via <a:srcRect>),
	// and best-effort fit the image inside the existing box preserving aspect ratio.
	const headerFile = zip.file(HEADER_PART);
	if (headerFile) {
		try {
			const h = headerFile.asText();
			const idx = h.indexOf(`r:embed="${relId}"`);
			const start = h.lastIndexOf("<w:drawing>", idx);
			const end = h.indexOf("</w:drawing>", idx) + "</w:drawing>".length;
			if (idx !== -1 && start !== -1 && end !== -1) {
				let blk = h.slice(start, end);

				// 1) remove the source-rectangle crop so the full image is shown
				blk = blk.replace(/<a:srcRect\b[^>]*\/>/g, "");

				// 2) fit inside the box (read the box from wp:extent), keep aspect ratio
				const size = imageSize(bytes);
				const extentMatch = blk.match(/<wp:extent cx="(\d+)" cy="(\d+)"\/>/);
				const aMatch = blk.match(/<a:ext cx="(\d+)" cy="(\d+)"\/>/);
				if (size && size.w > 0 && size.h > 0 && extentMatch) {
					const boxW = +extentMatch[1], boxH = +extentMatch[2];
					const boxRatio = boxW / boxH;
					const imgRatio = size.w / size.h;
					let newW: number, newH: number;
					if (imgRatio >= boxRatio) { newW = boxW; newH = Math.round(boxW / imgRatio); }
					else { newH = boxH; newW = Math.round(boxH * imgRatio); }
					blk = blk.replace(/<wp:extent cx="\d+" cy="\d+"\/>/, `<wp:extent cx="${newW}" cy="${newH}"/>`);
					// keep the pic frame (a:ext) scaled to the original wp:extent->a:ext ratio
					if (aMatch) {
						const f = +aMatch[1] / boxW || 1;
						blk = blk.replace(/<a:ext cx="\d+" cy="\d+"\/>/, `<a:ext cx="${Math.round(newW * f)}" cy="${Math.round(newH * f)}"/>`);
					}
				}
				zip.file(HEADER_PART, h.slice(0, start) + blk + h.slice(end));
			}
		} catch {
			/* leave the drawing unchanged if it can't be parsed */
		}
	}
}

/** Fill the template with `data` and return the generated .docx as a Blob. */
export function generatePSR(templateData: ArrayBuffer | Uint8Array | string, data: StatusReportData): Blob {
	const zip = new PizZip(templateData as never);
	addProjectDateLines(zip);
	const doc = new Docxtemplater(zip, { paragraphLoop: true, linebreaks: true });
	try {
		doc.render(buildContext(data));
	} catch (e) {
		const err = e as { properties?: { errors?: Array<{ properties?: { explanation?: string } }> }; message?: string };
		if (err.properties && err.properties.errors) {
			const msg = err.properties.errors
				.map((x) => x.properties && x.properties.explanation)
				.filter(Boolean)
				.join("\n");
			if (msg) err.message = msg;
		}
		throw e;
	}

	const out = doc.getZip();

	// Relabel "Project Sponsor" -> "Account Manager".
	relabelContactSection(out);

	// Render the company name from the API (defaults to the template's built-in name).
	renderCompanyName(out, data.company?.name);

	// Company logo (base64) -> large header image (rId1). Blank when none supplied.
	const companyLogo = decodeBase64Image(data.company?.logo);
	if (companyLogo) injectLogo(out, "rId1", companyLogo);
	else blankLogo(out, "rId1");

	// Customer logo (base64) -> header box (rId2). Blank when none supplied.
	const customerLogo = decodeBase64Image(data.customer?.logo);
	if (customerLogo) injectLogo(out, "rId2", customerLogo);
	else blankLogo(out, "rId2");

	return out.generate({ type: "blob", mimeType: WORD_MIME }) as Blob;
}
