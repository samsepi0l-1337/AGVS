/**
 * Lightweight MIME sniffing for admin uploads (no extra dependency).
 * Match supported signatures; the declared MIME is only a hint for ZIP containers.
 */
export function fileTypeFromBuffer(buffer: Buffer, declared: string): string {
	if (
		buffer.length >= 3 &&
		buffer[0] === 0xff &&
		buffer[1] === 0xd8 &&
		buffer[2] === 0xff
	) {
		return "image/jpeg";
	}
	if (
		buffer.length >= 8 &&
		buffer[0] === 0x89 &&
		buffer[1] === 0x50 &&
		buffer[2] === 0x4e &&
		buffer[3] === 0x47 &&
		buffer[4] === 0x0d &&
		buffer[5] === 0x0a &&
		buffer[6] === 0x1a &&
		buffer[7] === 0x0a
	) {
		return "image/png";
	}
	if (
		buffer.length >= 12 &&
		buffer.toString("latin1", 0, 4) === "RIFF" &&
		buffer.toString("latin1", 8, 12) === "WEBP"
	) {
		return "image/webp";
	}
	if (buffer.length >= 5 && buffer.toString("latin1", 0, 5) === "%PDF-") {
		return "application/pdf";
	}
	if (
		buffer.length >= 8 &&
		buffer[0] === 0xd0 &&
		buffer[1] === 0xcf &&
		buffer[2] === 0x11 &&
		buffer[3] === 0xe0 &&
		buffer[4] === 0xa1 &&
		buffer[5] === 0xb1 &&
		buffer[6] === 0x1a &&
		buffer[7] === 0xe1
	) {
		return "application/vnd.ms-excel";
	}
	if (
		buffer.length >= 4 &&
		buffer[0] === 0x50 &&
		buffer[1] === 0x4b &&
		buffer[2] === 0x03 &&
		buffer[3] === 0x04
	) {
		// ZIP signature is not proof of workbook contents; keep the XLSX MIME hint.
		if (
			declared ===
			"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
		) {
			return declared;
		}
	}
	if (buffer.length >= 12 && buffer.toString("latin1", 4, 8) === "ftyp") {
		return "video/mp4";
	}
	return "application/octet-stream";
}
