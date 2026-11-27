/**
 * The policy fields the LLM is asked to extract. This list drives the prompt, the response schema
 * and normalisation, so adding a field is a one-line change here plus a normaliser.
 * Descriptions are written for the model: say what to read and what NOT to confuse it with.
 */
export const EXTRACTION_FIELDS = {
  insurer: "Insurance company that issued THIS policy.",
  previousInsurer:
    "Insurance company of the PREVIOUS policy (previous insurance / previous policy details).",
  policyType:
    'The FULL product title as printed on the schedule, including the vehicle class words, e.g. "Reliance Private Car Package Policy", "Private Car Comprehensive Policy", "Digit Private Car Liability Only Policy", "Stand-alone Own Damage Policy".',
  vehicleClass:
    'Vehicle class / line of business as printed anywhere, including inside the policy title (e.g. "Private Car" in "Private Car Package Policy"), e.g. "Private Car", "Two Wheeler", "Goods Carrying Vehicle". null only if no class is printed at all.',
  vehicleMake: "Vehicle make / manufacturer.",
  vehicleModel:
    "Vehicle model, without the variant when the two are printed separately.",
  variant: "Vehicle variant / sub-type, if printed separately from the model.",
  bodyType: "Body type if printed (e.g. Hatchback, Sedan, SUV).",
  fuelType:
    "Fuel type, ONLY if a fuel field or label is printed. Never infer it from the model or variant name. null if not printed.",
  cubicCapacity: "Engine cubic capacity in cc as printed.",
  manufactureYear:
    "Year (or month-year) of manufacture exactly as printed, even if it looks invalid.",
  registrationDate: "Date or year of first registration, if printed.",
  registrationNumber: "Vehicle registration number exactly as printed.",
  rtoLocation: "RTO / registering-authority location as printed.",
  ncbPercent:
    "No Claim Bonus % applied as a discount on THIS policy's own-damage premium (e.g. the % in 'Less: No Claim Bonus (35%)'). NOT the NCB printed in the previous-policy details. null if no NCB applies.",
  previousNcbPercent:
    "NCB % of the PREVIOUS policy, if printed in the previous-policy details.",
  policyStartDate:
    "Start date of THIS policy's period (for a liability-only policy: the third-party cover start).",
  policyEndDate: "End date of THIS policy's period.",
  issueDate: "Policy issue / issuance / invoice date, if printed.",
  previousPolicyStartDate: "Start date of the PREVIOUS policy, if printed.",
  previousPolicyEndDate: "Expiry / end date of the PREVIOUS policy.",
  previousPolicyType:
    "Cover type of the PREVIOUS policy (e.g. Package, Comprehensive, Liability only), if printed.",
  odPremium:
    "NET own-damage premium of THIS policy: the OD total AFTER the NCB deduction (including add-ons), on a line such as 'Net Own Damage Premium' or 'TOTAL OWN DAMAGE PREMIUM'. NOT 'Basic OD', 'Total Basic Own Damage Premium' or any amount before the NCB deduction.",
  tpPremium:
    "Basic third-party liability premium (the 'Basic TP' line, not the total liability premium).",
  netPremium:
    "Net / total premium BEFORE GST (total package or total liability premium).",
  gst: "Total GST / tax amount.",
  totalPremium: "Total / final premium INCLUDING GST.",
  paOwnerDriver:
    "Compulsory Personal Accident (PA / CPA) cover for the owner-driver: its premium amount, or the printed text if not opted (e.g. 'NA', '--'). NOT the compulsory deductible (IMT-22) and NOT PA for passengers or paid drivers. null if no such line is printed.",
  addOnCovers:
    "Comma-separated names of the add-on covers INCLUDED in this policy (e.g. Zero Depreciation, Engine Protector). Do not list covers marked No / not opted. null if none.",
} as const;

export type ExtractionField = keyof typeof EXTRACTION_FIELDS;
export const FIELD_NAMES = Object.keys(EXTRACTION_FIELDS) as ExtractionField[];

/** Human-readable labels for the UI and the trace. */
export const FIELD_LABELS: Record<string, string> = {
  insurer: "Insurer",
  previousInsurer: "Previous insurer",
  policyType: "Policy type",
  vehicleClass: "Vehicle class",
  vehicleMake: "Make",
  vehicleModel: "Model",
  variant: "Variant",
  bodyType: "Body type",
  fuelType: "Fuel",
  cubicCapacity: "Engine (cc)",
  manufactureYear: "Manufacture year",
  registrationDate: "Registration date",
  registrationNumber: "Registration number",
  rtoLocation: "RTO location",
  ncbPercent: "NCB %",
  previousNcbPercent: "Previous NCB %",
  policyStartDate: "Policy start",
  policyEndDate: "Policy end",
  issueDate: "Issue date",
  previousPolicyStartDate: "Previous policy start",
  previousPolicyEndDate: "Previous policy end",
  previousPolicyType: "Previous policy type",
  odPremium: "OD premium (net)",
  tpPremium: "TP premium (basic)",
  netPremium: "Net premium (before GST)",
  gst: "GST",
  totalPremium: "Total premium",
  paOwnerDriver: "PA owner-driver",
  addOnCovers: "Add-on covers",
  // derived
  rtoCode: "RTO code",
  rtoCodeSeries: "RTO code (with series letter)",
  state: "State",
  businessType: "Business type",
  coverGapDays: "Gap since previous cover (days)",
  vehicleAgeYears: "Vehicle age (years)",
};
