const fs = require('fs');
const path = require('path');

const CUSTOM_DIR = path.resolve(__dirname, '..', 'public', 'uploads', 'privacy');
const CUSTOM_PATH = path.join(CUSTOM_DIR, 'privacyNotice.pdf');
const DEFAULT_PATH = path.resolve(__dirname, '..', 'public', 'pdf', 'privacyNotice.pdf');

function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
    if (bytes < 1024) return `${bytes} B`;
    const kb = bytes / 1024;
    if (kb < 1024) {
        return `${kb.toFixed(1).replace('.', ',')} KB`;
    }
    const mb = kb / 1024;
    return `${mb.toFixed(1).replace('.', ',')} MB`;
}

class PrivacyNoticeService {
    static get CUSTOM_DIR() {
        return CUSTOM_DIR;
    }

    static get CUSTOM_PATH() {
        return CUSTOM_PATH;
    }

    static get DEFAULT_PATH() {
        return DEFAULT_PATH;
    }

    /**
     * Return the active privacy notice PDF path (custom upload if present, else bundled default).
     * @returns {string|null}
     */
    static getActiveFilePath() {
        if (fs.existsSync(CUSTOM_PATH)) {
            return CUSTOM_PATH;
        }
        if (fs.existsSync(DEFAULT_PATH)) {
            return DEFAULT_PATH;
        }
        return null;
    }

    /**
     * Return metadata about the currently active privacy notice document.
     * @returns {object}
     */
    static getInfo() {
        const isCustom = fs.existsSync(CUSTOM_PATH);
        const filePath = isCustom ? CUSTOM_PATH : (fs.existsSync(DEFAULT_PATH) ? DEFAULT_PATH : null);

        if (!filePath) {
            return {
                exists: false,
                isCustom: false,
                filePath: null,
                sizeBytes: 0,
                formattedSize: '',
                updatedAt: null,
                formattedDate: '',
                version: null
            };
        }

        const stats = fs.statSync(filePath);
        return {
            exists: true,
            isCustom,
            filePath,
            sizeBytes: stats.size,
            formattedSize: formatBytes(stats.size),
            updatedAt: stats.mtime,
            formattedDate: stats.mtime.toLocaleString('nl-BE', {
                timeZone: 'Europe/Brussels',
                day: 'numeric',
                month: 'long',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit'
            }),
            version: Math.floor(stats.mtimeMs)
        };
    }

    /**
     * Validate that a buffer starts with a valid PDF header (allowing optional UTF-8 BOM).
     * @param {Buffer} buffer
     * @returns {boolean}
     */
    static isValidPdfBuffer(buffer) {
        if (!Buffer.isBuffer(buffer) || buffer.length < 5) {
            return false;
        }
        const offset = (buffer[0] === 0xEF && buffer[1] === 0xBB && buffer[2] === 0xBF) ? 3 : 0;
        return buffer.length >= offset + 5 && buffer.subarray(offset, offset + 5).toString('ascii') === '%PDF-';
    }

    /**
     * Validate and atomically save a custom privacy notice PDF.
     * @param {Buffer} buffer
     * @returns {string}
     */
    static saveCustomPdf(buffer) {
        if (!this.isValidPdfBuffer(buffer)) {
            throw new Error('Het geüploade bestand is geen geldig PDF-document.');
        }

        fs.mkdirSync(CUSTOM_DIR, { recursive: true });
        const tmpPath = `${CUSTOM_PATH}.tmp-${process.pid}-${Date.now()}`;
        try {
            fs.writeFileSync(tmpPath, buffer);
            fs.renameSync(tmpPath, CUSTOM_PATH);
            return CUSTOM_PATH;
        } catch (err) {
            try {
                if (fs.existsSync(tmpPath)) {
                    fs.unlinkSync(tmpPath);
                }
            } catch (_) {
                // Ignore cleanup failure
            }
            throw err;
        }
    }

    /**
     * Remove any custom uploaded privacy notice so the bundled default is used again.
     * @returns {boolean} True if a custom document was removed, false otherwise.
     */
    static resetToDefault() {
        if (fs.existsSync(CUSTOM_PATH)) {
            fs.unlinkSync(CUSTOM_PATH);
            return true;
        }
        return false;
    }
}

module.exports = PrivacyNoticeService;
