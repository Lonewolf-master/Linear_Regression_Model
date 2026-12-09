import * as XLSX from "xlsx";

const MAX_BYTES = 20 * 1024 * 1024; // 20 MB — browser upload limit

/**
 * Reads a CSV / TSV / XLSX / XLS file into { columns, rows }.
 * Uses SheetJS so comma-, semicolon- and tab-separated files all work, as do
 * real .xlsx workbooks (first sheet).
 */
export async function parseTableFile(file, { maxBytes = MAX_BYTES, maxRows = 0 } = {}) {
  if (!file) throw new Error("No file selected.");
  if (file.size > maxBytes) {
    throw new Error(
      `File is ${(file.size / 1024 / 1024).toFixed(1)} MB; the limit is ${(maxBytes / 1024 / 1024).toFixed(0)} MB.`
    );
  }

  const buffer = await file.arrayBuffer();
  let workbook;
  try {
    workbook = XLSX.read(buffer, {
      type: "array",
      cellDates: false,
      raw: false,
      // sheetRows stops parsing after N rows, which keeps `--limit` fast on
      // large files. +1 because the header occupies the first row.
      ...(maxRows > 0 ? { sheetRows: maxRows + 1 } : {})
    });
  } catch {
    throw new Error("Could not read that file. Expected a .csv, .tsv, .xlsx or .xls file.");
  }

  const sheetName = workbook.SheetNames?.[0];
  if (!sheetName) throw new Error("The workbook has no sheets.");
  const sheet = workbook.Sheets[sheetName];

  const matrix = XLSX.utils.sheet_to_json(sheet, { header: 1, blankrows: false, defval: "" });
  if (matrix.length === 0) throw new Error("The file is empty.");

  const headers = matrix[0].map((value) => String(value).trim());
  if (!headers.some(Boolean)) throw new Error("The first row must contain column headers.");

  const rows = matrix
    .slice(1)
    .filter((row) => row.some((cell) => String(cell).trim() !== ""))
    .map((row) => {
      const record = {};
      headers.forEach((header, index) => {
        if (!header) return;
        record[header] = row[index] === undefined ? "" : row[index];
      });
      return record;
    });

  if (rows.length === 0) throw new Error("No data rows found beneath the header row.");

  return { columns: headers.filter(Boolean), rows, sheetName };
}

/** Normalises a header for fuzzy matching: lowercase, alphanumerics only. */
function normalise(value) {
  return String(value)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

/**
 * Alternative header spellings that normalisation alone cannot catch.
 * Maps normalised header -> model field name.
 */
const ALIASES = {
  sex: "gender",
  gpa: "semester_gpa",
  semgpa: "semester_gpa",
  semestergpa: "semester_gpa",
  firstsemestergpa: "semester_gpa",
  portal: "portal_logins",
  numlogins: "portal_logins",
  feepaid: "pct_fee_paid",
  tuitions: "annual_tuition_fcfa",
  entryscore: "entry_score_0_100",
  ages: "age_at_entry"
};

/**
 * Maps uploaded columns onto model fields.
 * Exact (case-insensitive) matches win; then a normalised match, then a known
 * alias. Returns { mapping, unmatched, ignored } where mapping is
 * { modelField: uploadedColumn }.
 */
export function autoMapColumns(columns, fields) {
  const mapping = {};
  const used = new Set();
  const byNormalised = new Map(columns.map((column) => [normalise(column), column]));

  for (const field of fields) {
    const exact = columns.find((column) => column.toLowerCase() === field.name.toLowerCase());
    if (exact) {
      mapping[field.name] = exact;
      used.add(exact);
      continue;
    }
    const fuzzy = byNormalised.get(normalise(field.name));
    if (fuzzy && !used.has(fuzzy)) {
      mapping[field.name] = fuzzy;
      used.add(fuzzy);
    }
  }

  // Third pass: known aliases (e.g. "Sex" -> gender, "GPA" -> semester_gpa).
  for (const field of fields) {
    if (mapping[field.name]) continue;
    const alias = Object.entries(ALIASES).find(([, target]) => target === field.name)?.[0];
    if (!alias) continue;
    const column = columns.find((candidate) => !used.has(candidate) && normalise(candidate) === alias);
    if (column) {
      mapping[field.name] = column;
      used.add(column);
    }
  }

  const unmatched = fields.filter((field) => !mapping[field.name]).map((field) => field.name);
  const ignored = columns.filter((column) => !used.has(column));

  return { mapping, unmatched, ignored };
}

/** Finds the uploaded column that can label a row (student ID / name). */
export function findLabelColumn(columns) {
  const direct = columns.find((column) =>
    /^(student_?id|id|name|full_?name|matricule|index_?number)$/i.test(column.trim())
  );
  if (direct) return direct;
  const fuzzy = columns.find((column) => /student|matric|index_?number/i.test(column));
  return fuzzy ?? columns[0] ?? null;
}

/**
 * Builds API payloads from uploaded rows using the confirmed mapping.
 * Empty cells become "" so the backend imputes them.
 */
export function buildStudents(rows, mapping) {
  return rows.map((row) => {
    const student = {};
    for (const [field, column] of Object.entries(mapping)) {
      if (!column) continue;
      const raw = row[column];
      const value = raw === null || raw === undefined ? "" : String(raw).trim();
      student[field] = value === "" ? "" : value;
    }
    return student;
  });
}
