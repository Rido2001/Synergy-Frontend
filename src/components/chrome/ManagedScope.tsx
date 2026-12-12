import { useAuth } from "@/context/AuthContext";

/** The account managers (sales director's team) or departments (department leader) the signed-in
 *  user manages, as tags. Renders nothing for other roles. */
export function ManagedScope({ className }: { className?: string }) {
  const scope = useAuth().user?.managedScope;
  if (!scope) return null;

  const isTeam = scope.type === "team";
  const label = isTeam
    ? scope.names.length === 1 ? "Account Manager" : "Account Managers"
    : scope.names.length === 1 ? "Department" : "Departments";

  return (
    <div className={className}>
      <div className="mb-1 text-xs uppercase tracking-[0.04em] text-text-3">Managing {label}</div>
      <div className="flex flex-wrap gap-1">
        {scope.names.length ? (
          scope.names.map((n) => (
            <span key={n} className="tag tag-accent tag-wrap">
              {n}
            </span>
          ))
        ) : (
          <span className="tag tag-wrap tag-amber">None set</span>
        )}
      </div>
    </div>
  );
}
