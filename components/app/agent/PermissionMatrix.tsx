import {
  PERMISSIONS,
  PERMISSION_GROUPS,
  type PermissionSwitch,
} from "@/lib/agentPermissions";

/**
 * What the agent may do, printed from `lib/agentPermissions.ts`: the same
 * list the tests check against the real commands. The two switches show the
 * state their own tools read from the server.
 */
export function PermissionMatrix({ switches }: { switches: PermissionSwitch[] }) {
  return (
    <div className="space-y-5">
      {PERMISSION_GROUPS.map((group) => (
        <section key={group.id} aria-labelledby={`permission-${group.id}`}>
          <h4
            id={`permission-${group.id}`}
            className="text-[15px] font-semibold text-neutral-100"
          >
            {group.title}
          </h4>
          <p className="mt-0.5 text-[13px] text-neutral-500">{group.lead}</p>
          <ul className="mt-2 space-y-2">
            {PERMISSIONS.filter((row) => row.group === group.id).map((row) => (
              <li key={row.id}>
                <p className="text-[15px] text-neutral-200">{row.capability}</p>
                <p className="text-[13px] leading-relaxed text-neutral-400">
                  {row.enforcedBy}
                </p>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <section aria-labelledby="permission-switches">
        <h4 id="permission-switches" className="text-[15px] font-semibold text-neutral-100">
          Switches right now
        </h4>
        <dl className="mt-2 space-y-2">
          {switches.map((item) => (
            <div key={item.id}>
              <dt className="text-[15px] text-neutral-200">
                {item.label}: <span className="text-accent-200">{item.state}</span>
              </dt>
              <dd className="text-[13px] leading-relaxed text-neutral-400">{item.note}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
