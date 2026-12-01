const MAX_PAISE = 2_147_483_647;

export function parseRupees(value: string): number | null {
  const match = /^(\d{1,8})(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!match) return null;

  const [, whole, fraction = ""] = match;
  const paise = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return paise <= MAX_PAISE ? paise : null;
}

function checkPaise(value: number) {
  if (!Number.isInteger(value) || value < 0 || value > MAX_PAISE) {
    throw new RangeError("Payroll amounts must fit in whole, nonnegative paise.");
  }
}

export function decimalRupees(paise: number): string {
  checkPaise(paise);
  const whole = Math.floor(paise / 100);
  const fraction = String(paise % 100).padStart(2, "0");
  return `${whole}.${fraction}`;
}

export function calculatePayroll(input: {
  basePaise: number;
  recurringEarningsPaise: number;
  recurringDeductionsPaise: number;
  additionalEarningsPaise: number;
  additionalDeductionsPaise: number;
}): { grossPaise: number; deductionsPaise: number; netPaise: number } {
  const { basePaise, recurringEarningsPaise, recurringDeductionsPaise, additionalEarningsPaise, additionalDeductionsPaise } = input;
  [basePaise, recurringEarningsPaise, recurringDeductionsPaise, additionalEarningsPaise, additionalDeductionsPaise].forEach(checkPaise);

  const grossPaise = basePaise + recurringEarningsPaise + additionalEarningsPaise;
  const deductionsPaise = recurringDeductionsPaise + additionalDeductionsPaise;
  checkPaise(grossPaise);
  checkPaise(deductionsPaise);

  const netPaise = grossPaise - deductionsPaise;
  if (netPaise < 0) throw new RangeError("Payroll deductions exceed gross pay.");

  return { grossPaise, deductionsPaise, netPaise };
}
