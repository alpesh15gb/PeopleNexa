import { downloadPayroll, type PayrollDownloadParams } from "../download";

export function GET(request: Request, context: PayrollDownloadParams) {
  return downloadPayroll(request, context, "attendance");
}
