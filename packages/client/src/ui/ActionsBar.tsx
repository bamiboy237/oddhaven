import { ACTION_LABELS, type LifeAction } from "../life.js";

export function ActionsBar(props: {
  actions: LifeAction[];
  onAction: (action: LifeAction) => void;
  onLook: () => void;
}) {
  return (
    <div className="actions-bar">
      <button className="action-chip look" onClick={props.onLook}>
        Look
        <span className="action-hint">Around you</span>
      </button>
      {props.actions.map((action) => {
        const meta = ACTION_LABELS[action];
        return (
          <button key={action} className="action-chip" onClick={() => props.onAction(action)}>
            {meta.label}
            <span className="action-hint">{meta.hint}</span>
          </button>
        );
      })}
    </div>
  );
}
