// Resource Profiles
import { PageHead, Icon, Avatar, Tag, Bar } from "@/components/ui-kit";
import { PPMData } from "@/lib/ppm-data";
import { EXEC_THRESHOLDS } from "@/routes/dashboards/exec/_exec-lib";

export default function ResourceProfiles() {
  return (
    <>
      <PageHead
        title="Resource Profiles"
        subtitle="Employee + skills + cost rate + availability (FR-401)"
        actions={
          <button className="btn primary">
            <Icon name="plus" size={13} />
            Add Resource
          </button>
        }
      />
      <div className="page-body">
        <div className="card" style={{ padding: 0 }}>
          <div className="list-toolbar">
            <button className="filter-chip">
              Skill <Icon name="plus" size={11} />
            </button>
            <button className="filter-chip">
              Department <Icon name="plus" size={11} />
            </button>
            <button className="filter-chip">
              Cost band <Icon name="plus" size={11} />
            </button>
            <span className="spacer" />
            <span className="muted text-xs">{PPMData.people.length} resources</span>
          </div>
          <table className="table">
            <thead>
              <tr>
                <th>Resource</th>
                <th>Role</th>
                <th>Department</th>
                <th>Skills</th>
                <th className="num">Cost rate</th>
                <th className="num">Util. (this wk)</th>
                <th>Availability</th>
              </tr>
            </thead>
            <tbody>
              {PPMData.people.map((p) => {
                const cur = PPMData.utilisation[p.id]?.[2] ?? 0;
                return (
                  <tr key={p.id}>
                    <td>
                      <div className="flex items-center gap-2">
                        <Avatar person={p} />
                        <div>
                          <div className="strong">{p.name}</div>
                          <div className="muted text-xs mono-tnum">{p.id}</div>
                        </div>
                      </div>
                    </td>
                    <td>{p.role}</td>
                    <td>
                      <Tag>{p.dept}</Tag>
                    </td>
                    <td>
                      <div className="flex gap-1" style={{ flexWrap: "wrap" }}>
                        {p.skills.map((s) => (
                          <Tag key={s}>{s}</Tag>
                        ))}
                      </div>
                    </td>
                    <td className="num mono-tnum">${p.rate}/h</td>
                    <td className="num" style={{ minWidth: 120 }}>
                      <div
                        className="flex items-center gap-2"
                        style={{ justifyContent: "flex-end" }}
                      >
                        <Bar
                          value={cur}
                          thin
                          color={cur > EXEC_THRESHOLDS.utilisation.high ? "red" : cur < EXEC_THRESHOLDS.utilisation.low ? "amber" : "green"}
                        />
                        <span className="mono-tnum" style={{ width: 32, textAlign: "right" }}>
                          {cur}%
                        </span>
                      </div>
                    </td>
                    <td>
                      <Tag color={cur > EXEC_THRESHOLDS.utilisation.high ? "red" : cur < EXEC_THRESHOLDS.utilisation.low ? "amber" : "green"}>
                        {cur > 100 ? "Over-allocated" : cur > 80 ? "Near capacity" : "Available"}
                      </Tag>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
