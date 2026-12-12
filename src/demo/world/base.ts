// Reference data of the demo world: one fictional company, its people, clients and lookups.
// Every name here is invented for the user manual's screenshots.
import type { RoleKey } from "@/lib/roles";

export interface Ref {
  id: string;
  name: string;
}

export interface Subsidiary extends Ref {
  currency: string;
}

export interface Department extends Ref {
  /** Counted on the People pages (utilisation, compliance) and the Department Leader views. */
  projectRelated: boolean;
  leaderId?: string;
}

export interface Employee extends Ref {
  email: string;
  jobTitle: string;
  departmentId: string;
  subsidiaryId: string;
  /** Portal roles; the first is the active one when signing in. */
  roles: RoleKey[];
  supervisorId?: string;
  /** NetSuite "Sales Rep" — account managers. */
  salesRep?: boolean;
  /** Books time on projects (timesheets, heatmap, utilisation). */
  jobResource: boolean;
  hireDate: string;
  /** Leavers: last day employed. */
  releaseDate?: string;
  /** Department Leader: the departments they manage. */
  managedDepartmentIds?: string[];
}

export interface Customer extends Ref {
  domain: Ref;
  subDomain: Ref;
  subsidiaryId: string;
  amId: string;
  /** The customer's own project contact (status report). */
  contact: string;
}

export interface Classification extends Ref {
  lessonsMandatory: boolean;
}

export interface AdminItem extends Ref {
  /** Utilisation category the hours fall in. */
  category: "vacation" | "training" | "admin";
}

export const SUBSIDIARIES: Subsidiary[] = [
  { id: "1", name: "Riyadh HQ", currency: "SAR" },
  { id: "2", name: "Jeddah Branch", currency: "SAR" },
];

export const DEPARTMENTS: Department[] = [
  { id: "101", name: "ERP Solutions", projectRelated: true, leaderId: "1007" },
  { id: "102", name: "Cloud & Infrastructure", projectRelated: true, leaderId: "1018" },
  { id: "103", name: "Data & Analytics", projectRelated: true, leaderId: "1019" },
  { id: "104", name: "Cybersecurity", projectRelated: true, leaderId: "1020" },
  { id: "105", name: "Digital Experience", projectRelated: true, leaderId: "1021" },
  { id: "106", name: "PMO & Governance", projectRelated: false },
  { id: "107", name: "Sales & Business Development", projectRelated: false },
  { id: "108", name: "Finance & Administration", projectRelated: false },
  { id: "109", name: "Executive Management", projectRelated: false },
];

const emp = (
  id: string,
  name: string,
  jobTitle: string,
  departmentId: string,
  roles: RoleKey[],
  extra: Partial<Employee> = {},
): Employee => ({
  id,
  name,
  email: `${name.toLowerCase().replace(/[^a-z ]/g, "").replace(/ +/g, ".")}@itelligencesys.com`,
  jobTitle,
  departmentId,
  subsidiaryId: "1",
  roles,
  jobResource: false,
  hireDate: "2021-02-14",
  ...extra,
});

// One persona per role (1001–1010), then the rest of the company.
export const EMPLOYEES: Employee[] = [
  emp("1001", "Hadi Mansour", "Systems Administrator", "108", ["admin"]),
  emp("1002", "Ridwaan", "PMO Lead", "106", ["pmo", "project_manager"], { jobResource: true, hireDate: "2019-09-01", email: "ridwaan@itelligencesys.com" }),
  emp("1003", "Khalid Al-Amri", "Portfolio Manager", "106", ["portfolio_manager"], { jobResource: true, hireDate: "2020-03-15" }),
  emp("1004", "Omar Farouk", "Senior Project Manager", "101", ["project_manager"], { jobResource: true, supervisorId: "1007", hireDate: "2020-06-01" }),
  emp("1005", "Priya Menon", "Senior ERP Consultant", "101", ["project_resource"], { jobResource: true, supervisorId: "1007", hireDate: "2022-01-09" }),
  emp("1006", "Daniel Okafor", "Account Manager", "107", ["account_manager"], { salesRep: true, supervisorId: "1008", hireDate: "2021-05-02" }),
  emp("1007", "Nadia Rahman", "Head of ERP Solutions", "101", ["department_leader"], { managedDepartmentIds: ["101"], hireDate: "2018-11-04" }),
  emp("1008", "James Whitfield", "Sales Director", "107", ["sales_director"], { hireDate: "2019-01-06" }),
  emp("1009", "Faisal Al-Qahtani", "Executive Director", "109", ["executive_director"], { hireDate: "2017-04-02" }),
  emp("1010", "Sara Youssef", "Finance Manager", "108", ["finance_team"], { hireDate: "2020-08-16" }),

  emp("1011", "Hana Saleh", "Project Manager", "102", ["project_manager"], { jobResource: true, supervisorId: "1018" }),
  emp("1012", "Rami Aziz", "Project Manager", "103", ["project_manager"], { jobResource: true, supervisorId: "1019" }),
  emp("1013", "Grace Mwangi", "Project Manager", "104", ["project_manager"], { jobResource: true, supervisorId: "1020" }),
  emp("1014", "Vikram Shah", "Project Manager", "105", ["project_manager"], { jobResource: true, supervisorId: "1021", subsidiaryId: "2" }),
  emp("1015", "Lina Barakat", "Account Manager", "107", ["account_manager"], { salesRep: true, supervisorId: "1008" }),
  emp("1016", "Tariq Hussein", "Account Manager", "107", ["account_manager"], { salesRep: true, supervisorId: "1008", subsidiaryId: "2" }),
  emp("1017", "Yousef Nasser", "Senior Account Manager", "107", ["account_manager"], { salesRep: true }),
  emp("1018", "Ali Hamdan", "Head of Cloud & Infrastructure", "102", ["department_leader"], { managedDepartmentIds: ["102"] }),
  emp("1019", "Mona Ezzat", "Head of Data & Analytics", "103", ["department_leader"], { managedDepartmentIds: ["103"] }),
  emp("1020", "Peter Nolan", "Head of Cybersecurity", "104", ["department_leader"], { managedDepartmentIds: ["104"] }),
  emp("1021", "Reem Abbas", "Head of Digital Experience", "105", ["department_leader"], { managedDepartmentIds: ["105"], subsidiaryId: "2" }),

  emp("1022", "Ahmed Saeed", "ERP Consultant", "101", ["project_resource"], { jobResource: true, supervisorId: "1007", hireDate: "2021-10-03" }),
  emp("1023", "Maria Santos", "Business Analyst", "101", ["project_resource"], { jobResource: true, supervisorId: "1007", hireDate: "2023-02-05" }),
  emp("1024", "Arjun Pillai", "ERP Developer", "101", ["project_resource"], { jobResource: true, supervisorId: "1007", hireDate: "2022-07-17" }),
  emp("1025", "Fatima Zahra", "Data Migration Specialist", "101", ["project_resource"], { jobResource: true, supervisorId: "1007", hireDate: "2024-01-14" }),
  emp("1026", "Bilal Akhtar", "Cloud Architect", "102", ["project_resource"], { jobResource: true, supervisorId: "1018", hireDate: "2020-11-01" }),
  emp("1027", "Kevin Otieno", "Systems Engineer", "102", ["project_resource"], { jobResource: true, supervisorId: "1018", hireDate: "2023-05-21" }),
  emp("1028", "Chen Wei", "DevOps Engineer", "102", ["project_resource"], { jobResource: true, supervisorId: "1018", hireDate: "2022-09-11" }),
  emp("1029", "Sana Malik", "Data Engineer", "103", ["project_resource"], { jobResource: true, supervisorId: "1019", hireDate: "2021-12-05" }),
  emp("1030", "Joseph Mathew", "BI Developer", "103", ["project_resource"], { jobResource: true, supervisorId: "1019", hireDate: "2022-04-10" }),
  emp("1031", "Rania Fakhoury", "Data Scientist", "103", ["project_resource"], { jobResource: true, supervisorId: "1019", hireDate: "2024-06-02" }),
  emp("1032", "Samuel Adeyemi", "Security Engineer", "104", ["project_resource"], { jobResource: true, supervisorId: "1020", hireDate: "2021-08-15" }),
  emp("1033", "Huda Sharif", "GRC Consultant", "104", ["project_resource"], { jobResource: true, supervisorId: "1020", hireDate: "2023-03-12" }),
  emp("1034", "Ravi Kumar", "Full-Stack Developer", "105", ["project_resource"], { jobResource: true, supervisorId: "1021", subsidiaryId: "2", hireDate: "2022-02-20" }),
  emp("1035", "Dina Mostafa", "UX Designer", "105", ["project_resource"], { jobResource: true, supervisorId: "1021", subsidiaryId: "2", hireDate: "2023-09-03" }),
  emp("1036", "Ibrahim Jaber", "Mobile Developer", "105", ["project_resource"], { jobResource: true, supervisorId: "1021", subsidiaryId: "2", hireDate: "2024-03-24" }),
  emp("1037", "Noor Al-Huda", "ERP Consultant", "101", ["project_resource"], { jobResource: true, supervisorId: "1007", hireDate: "2021-03-07", releaseDate: "2026-08-31" }),
  emp("1038", "Mohammed Idris", "Data Engineer", "103", ["project_resource"], { jobResource: true, supervisorId: "1019", hireDate: "2026-10-04" }),
  emp("1039", "Aisha Karim", "Accountant", "108", ["finance_team"]),
  emp("1040", "Salma Ghanem", "Procurement Officer", "108", []),
];

export const VENDORS: Ref[] = [
  { id: "2001", name: "Apex Cloud Partners" },
  { id: "2002", name: "DataBridge Consulting" },
  { id: "2003", name: "SecureLayer Labs" },
  { id: "2004", name: "Northstar Software Distribution" },
];

const domain = (id: string, name: string): Ref => ({ id, name });
const GOV = domain("1", "Government");
const FIN = domain("2", "Financial Services");
const ENERGY = domain("3", "Energy & Utilities");
const HEALTH = domain("4", "Healthcare");
const LOGI = domain("5", "Logistics & Retail");

export const CUSTOMERS: Customer[] = [
  { id: "3001", name: "Najd Development Authority", domain: GOV, subDomain: { id: "11", name: "Agencies" }, subsidiaryId: "1", amId: "1017", contact: "Eng. Waleed Al-Harbi" },
  { id: "3002", name: "Al Wadi Municipality", domain: GOV, subDomain: { id: "12", name: "Municipalities" }, subsidiaryId: "2", amId: "1017", contact: "Mr. Saad Al-Otaibi" },
  { id: "3003", name: "Gulf Crescent Bank", domain: FIN, subDomain: { id: "21", name: "Banking" }, subsidiaryId: "1", amId: "1006", contact: "Ms. Hessa Al-Mutairi" },
  { id: "3004", name: "Oasis Takaful Insurance", domain: FIN, subDomain: { id: "22", name: "Insurance" }, subsidiaryId: "1", amId: "1006", contact: "Mr. Fahad Al-Dosari" },
  { id: "3005", name: "Falcon Capital", domain: FIN, subDomain: { id: "23", name: "Investment" }, subsidiaryId: "1", amId: "1006", contact: "Ms. Lara Haddad" },
  { id: "3006", name: "Summit Energy Services", domain: ENERGY, subDomain: { id: "31", name: "Oil & Gas" }, subsidiaryId: "1", amId: "1015", contact: "Eng. Majed Al-Shammari" },
  { id: "3007", name: "Tihama Power Company", domain: ENERGY, subDomain: { id: "32", name: "Utilities" }, subsidiaryId: "2", amId: "1015", contact: "Eng. Nasser Al-Ghamdi" },
  { id: "3008", name: "Crescent Care Hospitals", domain: HEALTH, subDomain: { id: "41", name: "Hospitals" }, subsidiaryId: "2", amId: "1016", contact: "Dr. Amal Siddiqui" },
  { id: "3009", name: "Sahara Pharmacies", domain: HEALTH, subDomain: { id: "42", name: "Pharmacy" }, subsidiaryId: "2", amId: "1016", contact: "Mr. Karim Mansour" },
  { id: "3010", name: "Horizon Logistics", domain: LOGI, subDomain: { id: "51", name: "Logistics" }, subsidiaryId: "1", amId: "1015", contact: "Mr. Steven Clarke" },
];

export const CLASSIFICATIONS: Classification[] = [
  { id: "1", name: "Implementation", lessonsMandatory: true },
  { id: "2", name: "Managed Services", lessonsMandatory: false },
  { id: "3", name: "Consulting & Advisory", lessonsMandatory: true },
  { id: "4", name: "Support & Maintenance", lessonsMandatory: false },
  { id: "5", name: "Pre-sales", lessonsMandatory: false },
  { id: "6", name: "Internal", lessonsMandatory: false },
];

export const ACTIVITY_CODES: Ref[] = [
  { id: "1", name: "Professional Services" },
  { id: "2", name: "Software Licences" },
  { id: "3", name: "Hardware" },
  { id: "4", name: "Subcontracting" },
  { id: "5", name: "Training" },
  { id: "6", name: "Support & Maintenance" },
  { id: "7", name: "Travel & Expenses" },
  { id: "8", name: "Project Management" },
];

/** Service items a resource allocation bills against. */
export const BILLING_ITEMS: Ref[] = [
  { id: "501", name: "PS - Consultant Day Rate" },
  { id: "502", name: "PS - Senior Consultant Day Rate" },
  { id: "503", name: "PS - Project Management" },
  { id: "504", name: "PS - Developer Day Rate" },
  { id: "505", name: "PS - Architect Day Rate" },
  { id: "506", name: "Managed Service - Monthly Fee" },
  { id: "507", name: "Subcontractor Services" },
];

/** Administrative Time lines on the timesheet (SOW: leave, training, admin, travelling). */
export const ADMIN_ITEMS: AdminItem[] = [
  { id: "701", name: "Annual Leave", category: "vacation" },
  { id: "702", name: "Sick Leave", category: "admin" },
  { id: "703", name: "Training - Internal", category: "training" },
  { id: "704", name: "Training - External", category: "training" },
  { id: "705", name: "Admin Time", category: "admin" },
  { id: "706", name: "Travelling", category: "admin" },
];

export const EXPENSE_CATEGORIES: (Ref & { description: string })[] = [
  { id: "801", name: "Travel - Airfare", description: "Flights for project travel" },
  { id: "802", name: "Travel - Hotel", description: "Hotel accommodation" },
  { id: "803", name: "Meals & Entertainment", description: "Client meals and workshops" },
  { id: "804", name: "Local Transport", description: "Taxis, fuel and parking" },
  { id: "805", name: "Per Diem", description: "Daily travel allowance" },
  { id: "806", name: "Visa & Permits", description: "Visas and site permits" },
  { id: "807", name: "Software & Subscriptions", description: "Tools bought for the project" },
  { id: "808", name: "Printing & Stationery", description: "Printing, binding and supplies" },
];

export const RISK_ISSUE_CATEGORIES: Ref[] = [
  { id: "1", name: "Technical" },
  { id: "2", name: "Resource" },
  { id: "3", name: "Schedule" },
  { id: "4", name: "Budget" },
  { id: "5", name: "Scope" },
  { id: "6", name: "Vendor" },
  { id: "7", name: "Compliance" },
  { id: "8", name: "Client" },
];

export const LESSON_CLASSIFICATIONS: Ref[] = [
  { id: "1", name: "Planning & Estimation" },
  { id: "2", name: "Communication" },
  { id: "3", name: "Technical Delivery" },
  { id: "4", name: "Vendor Management" },
  { id: "5", name: "Resourcing" },
  { id: "6", name: "Client Management" },
];

export const PROJECT_FILE_CATEGORIES: Ref[] = [
  "P&L (Profit and Loss)",
  "Proposal",
  "Quotation",
  "Purchase Order (PO)",
  "Sales Order",
  "Contract",
  "Delivery Note",
  "Invoice",
  "Credit Note",
  "Debit Note",
  "Purchase Requisition",
  "Goods Received Note (GRN)",
  "Project Plan",
  "Progress Report",
  "Meeting Minutes",
  "Work Order",
  "Service Agreement",
  "Amendment / Addendum",
  "Handover Certificate",
  "Project Closure Report",
  "Conditional Closure",
  "Acceptance Certificate",
  "Completion Certificate",
  "Proof of Delivery",
  "Financial Statement",
  "Receipt / Payment Voucher",
  "Compliance Certificate",
  "Inspection Report",
  "Correspondence",
  "Other",
].map((name, i) => ({ id: String(i + 1), name }));

export const CURRENCIES: (Ref & { symbol: string })[] = [
  { id: "1", name: "SAR", symbol: "SAR" },
  { id: "2", name: "USD", symbol: "USD" },
  { id: "3", name: "EUR", symbol: "EUR" },
  { id: "4", name: "AED", symbol: "AED" },
  { id: "5", name: "GBP", symbol: "GBP" },
];

export const CLASSES: Ref[] = [
  { id: "1", name: "Professional Services" },
  { id: "2", name: "Managed Services" },
  { id: "3", name: "Licensing" },
];

export const LOCATIONS: Ref[] = [
  { id: "1", name: "Riyadh Office" },
  { id: "2", name: "Jeddah Office" },
  { id: "3", name: "Client Site" },
];

/** NetSuite employee groups the notification emails go to. */
export const EMAIL_GROUPS = {
  purchasingOfficers: ["1040"],
  salesOfficers: ["1015", "1016"],
};
