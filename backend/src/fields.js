/**
 * Form metadata for the 33 model inputs.
 *
 * Ranges mirror what actually occurs in legah_prepared_dataset.csv so the UI
 * cannot collect values outside the data the model was fitted on. The
 * `options` for select fields are read from the model config at runtime
 * (GET /api/schema) so they can never drift from the OneHotEncoder categories.
 */

export const FIELD_GROUPS = [
  {
    id: "admission",
    title: "Student & admission",
    description: "Who the student is and how they entered LEGah."
  },
  {
    id: "programme",
    title: "Programme",
    description: "What the student is enrolled in."
  },
  {
    id: "finance_admission",
    title: "Finances at registration",
    description: "Tuition, discount and registration fee status."
  },
  {
    id: "engagement",
    title: "Administrative & engagement",
    description: "Onboarding steps and campus activity."
  },
  {
    id: "academic",
    title: "First-semester academic performance",
    description: "Results recorded at the end of semester 1."
  },
  {
    id: "fee_behaviour",
    title: "Fee behaviour during the semester",
    description: "How tuition payments actually went."
  },
  {
    id: "digital",
    title: "Digital engagement",
    description: "Portal activity during the semester."
  }
];

export const FIELDS = [
  // --- Student & admission -------------------------------------------------
  {
    name: "gender",
    group: "admission",
    label: "Gender",
    type: "select"
  },
  {
    name: "age_at_entry",
    group: "admission",
    label: "Age at entry",
    type: "number",
    min: 16,
    max: 36,
    step: 1,
    default: 20,
    unit: "years"
  },
  {
    name: "from_crisis_region_nw_sw",
    group: "admission",
    label: "From a crisis region (NW/SW)",
    type: "toggle",
    default: 0,
    help: "1 if the student comes from the North-West or South-West region."
  },
  {
    name: "education_subsystem",
    group: "admission",
    label: "Education subsystem",
    type: "select"
  },
  {
    name: "entry_qualification",
    group: "admission",
    label: "Entry qualification",
    type: "select"
  },
  {
    name: "entry_score_0_100",
    group: "admission",
    label: "Entry score",
    type: "number",
    min: 0,
    max: 100,
    step: 0.1,
    default: 58,
    unit: "/ 100"
  },
  {
    name: "intake_year",
    group: "admission",
    label: "Intake year",
    type: "select"
  },
  {
    name: "admission_route",
    group: "admission",
    label: "Admission route",
    type: "select"
  },

  // --- Programme -----------------------------------------------------------
  {
    name: "specialty",
    group: "programme",
    label: "Specialty",
    type: "select"
  },
  {
    name: "programme",
    group: "programme",
    label: "Programme",
    type: "select"
  },
  {
    name: "entry_level",
    group: "programme",
    label: "Entry level",
    type: "number",
    min: 200,
    max: 500,
    step: 100,
    default: 200,
    unit: "level"
  },
  {
    name: "programme_semesters",
    group: "programme",
    label: "Programme length",
    type: "number",
    min: 2,
    max: 6,
    step: 1,
    default: 4,
    unit: "semesters"
  },

  // --- Finances at registration -------------------------------------------
  {
    name: "annual_tuition_fcfa",
    group: "finance_admission",
    label: "Annual tuition",
    type: "number",
    min: 0,
    max: 2000000,
    step: 5000,
    default: 450000,
    unit: "FCFA"
  },
  {
    name: "discount_pct",
    group: "finance_admission",
    label: "Discount",
    type: "number",
    min: 0,
    max: 100,
    step: 1,
    default: 0,
    unit: "%"
  },
  {
    name: "registration_fee_paid",
    group: "finance_admission",
    label: "Registration fee paid",
    type: "toggle",
    default: 1
  },
  {
    name: "sponsor",
    group: "finance_admission",
    label: "Sponsor",
    type: "select"
  },

  // --- Administrative & engagement ----------------------------------------
  {
    name: "id_card_photo_submitted",
    group: "engagement",
    label: "ID card photo submitted",
    type: "toggle",
    default: 1
  },
  {
    name: "events_registered",
    group: "engagement",
    label: "Events registered",
    type: "number",
    min: 0,
    max: 20,
    step: 1,
    default: 1,
    unit: "events"
  },

  // --- Academic performance ------------------------------------------------
  {
    name: "courses_registered",
    group: "academic",
    label: "Courses registered",
    type: "number",
    min: 0,
    max: 15,
    step: 1,
    default: 8
  },
  {
    name: "credits_attempted",
    group: "academic",
    label: "Credits attempted",
    type: "number",
    min: 0,
    max: 60,
    step: 1,
    default: 30
  },
  {
    name: "credits_earned",
    group: "academic",
    label: "Credits earned",
    type: "number",
    min: 0,
    max: 60,
    step: 1,
    default: 25
  },
  {
    name: "courses_failed",
    group: "academic",
    label: "Courses failed",
    type: "number",
    min: 0,
    max: 12,
    step: 1,
    default: 1
  },
  {
    name: "courses_absent_exam",
    group: "academic",
    label: "Courses missed at exam",
    type: "number",
    min: 0,
    max: 10,
    step: 1,
    default: 0
  },
  {
    name: "ca_missed_tests",
    group: "academic",
    label: "Continuous-assessment tests missed",
    type: "number",
    min: 0,
    max: 10,
    step: 1,
    default: 1
  },
  {
    name: "semester_gpa",
    group: "academic",
    label: "Semester GPA",
    type: "number",
    min: 0,
    max: 4,
    step: 0.01,
    default: 2.31,
    unit: "/ 4.0"
  },
  {
    name: "resit_courses",
    group: "academic",
    label: "Resit courses",
    type: "number",
    min: 0,
    max: 12,
    step: 1,
    default: 1
  },

  // --- Fee behaviour -------------------------------------------------------
  {
    name: "fee_due_fcfa",
    group: "fee_behaviour",
    label: "Fee due this semester",
    type: "number",
    min: 0,
    max: 1500000,
    step: 5000,
    default: 187500,
    unit: "FCFA"
  },
  {
    name: "pct_fee_paid",
    group: "fee_behaviour",
    label: "Share of fees paid",
    type: "number",
    min: 0,
    max: 1,
    step: 0.01,
    default: 0.97,
    unit: "0–1"
  },
  {
    name: "payments_count",
    group: "fee_behaviour",
    label: "Number of payments",
    type: "number",
    min: 0,
    max: 10,
    step: 1,
    default: 3
  },
  {
    name: "days_late_first_payment",
    group: "fee_behaviour",
    label: "Days late — first payment",
    type: "number",
    min: -60,
    max: 120,
    step: 1,
    default: -2,
    help: "Negative means the first payment arrived early.",
    unit: "days"
  },
  {
    name: "instalments_missed",
    group: "fee_behaviour",
    label: "Instalments missed",
    type: "number",
    min: 0,
    max: 5,
    step: 1,
    default: 0
  },
  {
    name: "results_blocked_by_fees",
    group: "fee_behaviour",
    label: "Results blocked by fees",
    type: "toggle",
    default: 0
  },

  // --- Digital engagement --------------------------------------------------
  {
    name: "portal_logins",
    group: "digital",
    label: "Portal logins",
    type: "number",
    min: 0,
    max: 60,
    step: 1,
    default: 13,
    unit: "logins"
  }
];
