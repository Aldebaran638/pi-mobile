// The @ panel: Skills only, filtered as you type. Picking one inserts the skill command so the user never
// types it, and the model receives exactly what a hand-typed command would send.
export interface SkillChoice {
	name: string;
	description: string;
}

export function SkillPicker({ choices, active, onPick }: { choices: SkillChoice[]; active: number; onPick: (name: string) => void }) {
	if (choices.length === 0) return <div className="skill-panel" role="listbox" aria-label="Skill"><p className="skill-empty">还没有 Skill</p></div>;
	return <div className="skill-panel" role="listbox" aria-label="Skill">
		{choices.map((choice, index) => <button key={choice.name} type="button" role="option"
			aria-selected={index === active}
			className={`skill-row${index === active ? " on" : ""}`}
			// mousedown, not click: the textarea must keep focus and the caret where it was.
			onMouseDown={event => { event.preventDefault(); onPick(choice.name); }}>
			<span className="skill-name">{choice.name}</span>
			<span className="skill-desc">{choice.description}</span>
		</button>)}
	</div>;
}