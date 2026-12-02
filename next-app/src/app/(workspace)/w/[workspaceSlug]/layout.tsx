import { Building2, LogOut } from "lucide-react";
import Link from "next/link";
import { WorkspaceNav, WorkspaceSection, WorkspaceSectionTitle } from "@/components/workspace-nav";
import { WorkspaceSearch } from "@/components/workspace-search";
import { ownProfileEmployeeId } from "@/lib/access";
import { getWorkspaceChoices, requireWorkspace } from "@/lib/auth";
import { logout } from "@/lib/auth-actions";
import { initials } from "@/lib/presentation";
import { workspaceDestinations, workspaceHasDirectory, workspaceSubpages } from "@/lib/workspace-navigation";

export default async function WorkspaceLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ workspaceSlug: string }>;
}) {
  const { workspaceSlug } = await params;
  const workspace = await requireWorkspace(workspaceSlug);
  const base = `/w/${workspace.tenant.slug}`;
  const destinations = workspaceDestinations(workspace);
  const subpages = workspaceSubpages(workspace, destinations);
  const canSwitchWorkspaces = (await getWorkspaceChoices(workspace.user.id)).length > 1;

  return (
    <div className="workspace-layout">
      <a className="skip-link" href="#main-content">Skip to content</a>
      <WorkspaceNav
        workspace={workspace.tenant.name}
        home={`${base}/home`}
        user={workspace.user.name}
        initials={initials(workspace.user.name)}
        role={workspace.membership.role.name}
        destinations={destinations}
      />
      <div className="workspace-main">
        <header className="workspace-topbar">
          <WorkspaceSectionTitle destinations={destinations} />
          <div className="topbar-account">
            {canSwitchWorkspaces && <Link className="topbar-sign-out" href="/workspaces" aria-label="Switch workspace">
              <Building2 size={17} aria-hidden /><span>Switch workspace</span>
            </Link>}
            <WorkspaceSearch pages={[...destinations, ...subpages]} />
            <form action={logout}>
              <button type="submit" className="topbar-sign-out" aria-label="Sign out">
                <LogOut size={17} aria-hidden />
                <span>Sign out</span>
              </button>
            </form>
          </div>
        </header>
        <div className="workspace-toolbar">
          <WorkspaceSection
            base={base}
            ownEmployeeId={ownProfileEmployeeId(workspace)}
            showDirectory={workspaceHasDirectory(workspace)}
            destinations={destinations}
            subpages={subpages}
          />
        </div>
        <main id="main-content" className="workspace-content">{children}</main>
      </div>
    </div>
  );
}
