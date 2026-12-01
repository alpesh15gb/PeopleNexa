import { EmployeeStatus, EmploymentType } from "@prisma/client";
import type { Prisma } from "@prisma/client";

export const statusNames: Record<EmployeeStatus, string> = {
  ACTIVE: "Active",
  ON_LEAVE: "On leave",
  INACTIVE: "Inactive",
};

export const employmentTypeNames: Record<EmploymentType, string> = {
  FULL_TIME: "Full time",
  PART_TIME: "Part time",
  CONTRACT: "Contract",
  INTERN: "Internship",
};

export const directoryEmployee = {
  id: true,
  employeeNumber: true,
  firstName: true,
  lastName: true,
  workEmail: true,
  department: true,
  jobTitle: true,
  location: true,
  status: true,
} satisfies Prisma.EmployeeSelect;

export const employeeProfile = {
  ...directoryEmployee,
  employmentType: true,
  startDate: true,
  managerId: true,
  createdAt: true,
  updatedAt: true,
  version: true,
} satisfies Prisma.EmployeeSelect;

export const employeeStatuses = Object.keys(statusNames) as EmployeeStatus[];
export const employmentTypes = Object.keys(employmentTypeNames) as EmploymentType[];

export const employeeDate = new Intl.DateTimeFormat("en", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

export function isRecordId(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

export type EmployeeFormValues = {
  employeeNumber: string;
  firstName: string;
  lastName: string;
  workEmail: string;
  department: string;
  jobTitle: string;
  location: string;
  managerId: string;
  employmentType: string;
  status: string;
  startDate: string;
  phone: string;
  personalEmail: string;
  version: string;
};

export type EmployeeFormState = {
  error?: string;
  fieldErrors?: Partial<Record<keyof EmployeeFormValues, string>>;
};

export const newEmployeeValues: EmployeeFormValues = {
  employeeNumber: "",
  firstName: "",
  lastName: "",
  workEmail: "",
  department: "",
  jobTitle: "",
  location: "",
  managerId: "",
  employmentType: EmploymentType.FULL_TIME,
  status: EmployeeStatus.ACTIVE,
  startDate: "",
  phone: "",
  personalEmail: "",
  version: "",
};
