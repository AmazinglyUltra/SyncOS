/**
 * Canonical formatting & legacy migration helpers for Academic Year and Semester labels.
 * Standard display format: "Year x | Semester y" (e.g. "Year 1 | Semester A").
 */

const LEGACY_YEAR_SUFFIX_REGEX = /^(Year\s+\d+)\s*[·\-–—/|]\s*(?:20\d{2}|תש[א-ת״"']+).*$/i;
const LEGACY_HEBREW_YEAR_SUFFIX_REGEX = /^(שנה\s+[א-ת\d]+)\s*[·\-–—/|]\s*(?:20\d{2}|תש[א-ת״"']+).*$/i;

/**
 * Strips legacy calendar-year / Hebrew-year suffixes from seeded or previously saved
 * academic year names (e.g. "Year 1 · 2026–2027 · תשפ״ז" -> "Year 1"), while leaving
 * custom user-defined names untouched.
 */
export function normalizeAcademicYearName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return '';

  const enMatch = trimmed.match(LEGACY_YEAR_SUFFIX_REGEX);
  if (enMatch && enMatch[1]) {
    return enMatch[1].replace(/\s+/g, ' ').trim();
  }

  const heMatch = trimmed.match(LEGACY_HEBREW_YEAR_SUFFIX_REGEX);
  if (heMatch && heMatch[1]) {
    return heMatch[1].replace(/\s+/g, ' ').trim();
  }

  return trimmed;
}

/**
 * Formats an academic year and semester into the canonical "Year x | Semester y" string.
 * Example: formatYearSemester("Year 1", "Semester A") -> "Year 1 | Semester A".
 */
export function formatYearSemester(
  yearName?: string | null,
  semesterName?: string | null,
): string {
  const cleanYear = yearName ? normalizeAcademicYearName(yearName) : '';
  const cleanSemester = semesterName ? semesterName.trim() : '';

  if (cleanYear && cleanSemester) {
    return `${cleanYear} | ${cleanSemester}`;
  }
  return cleanYear || cleanSemester || '';
}
