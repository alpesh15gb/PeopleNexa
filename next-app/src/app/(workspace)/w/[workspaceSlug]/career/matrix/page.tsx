import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { saveTalentAssessment } from "@/modules/talent/development-actions";
import { peopleFor, talentContext } from "@/modules/talent/server";
import { Button, Panel, Staff, Select, TalentNotice, TalentPage, staffName, type TalentSearch } from "@/modules/talent/ui";

export const metadata = { title: "Nine-box matrix" };
const bands = [{ value: "1", label: "Developing" }, { value: "2", label: "Established" }, { value: "3", label: "Strong" }];

export default async function CareerMatrix({ params, searchParams }: { params: Promise<{ workspaceSlug: string }>; searchParams: TalentSearch }) {
  const { workspaceSlug: slug } = await params;
  const { workspace, tenantId, manager } = await talentContext(slug, "career");
  if (!manager) notFound();
  const [staff, assessments] = await Promise.all([
    peopleFor(workspace, "career"),
    db.talentAssessment.findMany({ where: { tenantId }, select: { employeeId: true, performance: true, potential: true } }),
  ]);
  const people = new Map(staff.map((employee) => [employee.id, staffName(employee)]));
  const cells = new Map<string, string[]>();
  for (const assessment of assessments) {
    const employee = people.get(assessment.employeeId);
    if (!employee) continue;
    const key = `${assessment.performance}:${assessment.potential}`;
    cells.set(key, [...(cells.get(key) ?? []), employee]);
  }
  return (
    <TalentPage title="Nine-box matrix" description="Record manual performance and potential assessments." links={[{ href: `/w/${slug}/career`, label: "Development plans" }]}>
      <TalentNotice search={searchParams} />
      <Panel title="Place an employee">
        <form action={saveTalentAssessment.bind(null, slug)}>
          <div className="form-grid"><Staff staff={staff} /><Select name="performance" label="Performance" values={bands} /><Select name="potential" label="Potential" values={bands} /></div>
          <div className="form-actions"><Button>Save placement</Button></div>
        </form>
      </Panel>
      <Panel title="Performance and potential">
        <div className="table-wrap"><table className="data-table">
          <thead><tr><th scope="col">Performance</th>{bands.map((band) => <th key={band.value} scope="col">{band.label} potential</th>)}</tr></thead>
          <tbody>{bands.toReversed().map((row) => <tr key={row.value}>
            <th scope="row">{row.label}</th>
            {bands.map((column) => <td key={column.value}>{cells.get(`${row.value}:${column.value}`)?.join(", ") || "—"}</td>)}
          </tr>)}</tbody>
        </table></div>
      </Panel>
    </TalentPage>
  );
}
