// 配置视图：紧凑限额条与题库矩阵；题目默认折叠，改题后用开关确认通用检查。
import {useRef, useState} from "react";
import {Button, Input} from "../../components/common/Controls";
import {FormField} from "../../components/common/FormField";
import {Icon} from "../../components/common/Icon";
import {Popover} from "../../components/overlays/Popover";
import type {LabConfig} from "../../domain/labSamples";
import type {LabTrialPlan} from "../../domain/labTrial";
import {LabQuestionCard} from "./LabQuestionCard";
import {LIMIT_FIELDS, baseSample, fmtTokens, selectedCount, type LimitKey} from "./shared";

const LEVEL_FILTERS = [
  {key: "all", label: "全部"},
  {key: "1", label: "L1"},
  {key: "2", label: "L2"},
  {key: "3", label: "L3"},
] as const;
type LevelFilter = typeof LEVEL_FILTERS[number]["key"];

function Kv({label, children}:{label:string; children:React.ReactNode}){
  return <div className="lab-kv"><span className="lab-kv-label">{label}</span><span className="lab-kv-value">{children}</span></div>;
}

export function LabConfigView({config, plan, busy, onChange}:{
  config: LabConfig;
  plan?: LabTrialPlan;
  busy: boolean;
  onChange: (next: LabConfig) => void;
}){
  const [levelFilter, setLevelFilter] = useState<LevelFilter>("all");
  const [constraintsOpen, setConstraintsOpen] = useState(false);
  const constraintsAnchor = useRef<HTMLSpanElement>(null);

  const selected = selectedCount(config);
  const totalQuestions = config.questions.length;
  const limitsValid = LIMIT_FIELDS.every(field => {
    const value = config[field.key];
    return Number.isInteger(value) && value >= 1 && value <= field.max;
  });
  const totalAttempts = selected * config.repeat;
  const formula = limitsValid
    ? `MAX ${totalAttempts}× · ${totalAttempts * config.requests} 请求 · ${totalAttempts * config.minutes} 分 · ${fmtTokens(totalAttempts * config.tokens)} Token`
    : "参数超出范围";

  const changeLimit = (key: LimitKey, value: number) => {
    if (key === "repeat") onChange({...config, repeat: value});
    else if (key === "minutes") onChange({...config, minutes: value});
    else if (key === "requests") onChange({...config, requests: value});
    else onChange({...config, tokens: value});
  };

  const setQuestions = (next: LabConfig["questions"]) => onChange({...config, questions: next});
  const patchQuestion = (index: number, patch: {selected?: boolean; prompt?: string; generic?: boolean}) => {
    setQuestions(config.questions.map((row, i) => i === index ? {...row, ...patch} : row));
  };
  const cloneQuestion = (sourceIndex?: number) => {
    if (config.questions.length >= 12) return;
    const source = sourceIndex === undefined
      ? config.questions.find(row => row.selected) ?? config.questions[0]
      : config.questions[sourceIndex];
    if (!source) return;
    setQuestions([...config.questions, {...source, selected: true}]);
  };
  const allSelected = config.questions.every(row => row.selected);
  const toggleAll = () => {
    if (allSelected) setQuestions(config.questions.map((row, index) => ({...row, selected: index === 0})));
    else setQuestions(config.questions.map(row => ({...row, selected: true})));
  };

  const counts: Record<LevelFilter, number> = {all: totalQuestions, "1": 0, "2": 0, "3": 0};
  for (const row of config.questions) counts[String(baseSample(row.sample).level) as "1" | "2" | "3"]++;
  const visible = config.questions.map((row, index) => ({row, index}))
    .filter(({row}) => levelFilter === "all" || String(baseSample(row.sample).level) === levelFilter);

  const constraintCount = 1 + Math.max(1, plan?.constraints.length ?? 1);

  return <>
    <section className="lab-panel" aria-label="限额">
      <header className="lab-panel-head">
        <div className="lab-panel-title"><span className="lab-kicker">限额</span><span className="lab-meta">串行 · 单次上限</span></div>
        <span ref={constraintsAnchor}>
          <Button className="lab-outline-btn" aria-haspopup="dialog" aria-expanded={constraintsOpen}
            onClick={() => setConstraintsOpen(value => !value)}><Icon slot="ui.info" size={13}/><span>{`约束 · ${constraintCount}`}</span></Button>
        </span>
      </header>
      <div className="lab-budget">
        {LIMIT_FIELDS.map(field => {
          const value = config[field.key];
          const invalid = !Number.isInteger(value) || value < 1 || value > field.max;
          const hint = field.key === "tokens" ? fmtTokens(value) : `1–${field.max}`;
          return <FormField key={field.key} label={<span className="lab-limit-label"><span>{field.label}</span><em>{hint}</em></span>}>
            <Input aria-label={field.label} type="number" inputMode="numeric" min={1} max={field.max} step={field.step}
              value={value || ""} aria-invalid={invalid} onChange={event => changeLimit(field.key, Number(event.target.value))}/>
          </FormField>;
        })}
      </div>
      <div className="lab-budget-rail">
        <span className="lab-formula" data-invalid={!limitsValid}>{formula}</span>
        <span className="lab-meta" title={config.revision}>{`rev ${config.revision.slice(0, 8)}`}</span>
      </div>
      <Popover open={constraintsOpen} onClose={() => setConstraintsOpen(false)} anchorRef={constraintsAnchor} label="预设约束" className="lab-popover">
        <Kv label="注入 Skill">{plan?.skill ?? "minimalist-frontend-ui"}</Kv>
        <Kv label="项目规范">{plan?.constraints.join(" · ") || "frontend-rules.md"}</Kv>
        <Kv label="检查方式">{plan ? (plan.checkMode === "generic" ? "通用检查 + 人工盲评" : "题目专属检查 + 人工盲评") : "题目专属检查 + 人工盲评"}</Kv>
      </Popover>
    </section>

    <section className="lab-panel" aria-label="题库">
      <header className="lab-panel-head">
        <div className="lab-panel-title">
          <span className="lab-kicker">题库</span>
          <span className="lab-meta">{`已选 ${selected}/${totalQuestions}`}</span>
          <div className="lab-chips" role="group" aria-label="难度筛选">
            {LEVEL_FILTERS.map(level => <Button key={level.key} className="lab-chip" aria-pressed={levelFilter === level.key}
              onClick={() => setLevelFilter(level.key)}>{level.label}<span className="lab-chip-count">{counts[level.key]}</span></Button>)}
          </div>
        </div>
        <div className="lab-head-actions">
          <Button className="lab-chip" disabled={busy} onClick={toggleAll}>{allSelected ? "仅首题" : "全选"}</Button>
          <Button className="lab-chip lab-chip-on" disabled={busy || totalQuestions >= 12} aria-label="复制题目"
            onClick={() => cloneQuestion()}><Icon slot="ui.plus" size={12}/><span>复制</span></Button>
        </div>
      </header>
      <div className="lab-case-list">
        {visible.length === 0 && <p className="lab-empty" role="status">该难度暂无题目</p>}
        {visible.map(({row, index}) => <LabQuestionCard key={`${index}:${row.sample}`}
          sampleId={row.sample} prompt={row.prompt} selected={row.selected} generic={row.generic}
          index={index} total={totalQuestions} busy={busy} isClone={index >= 3} canClone={totalQuestions < 12}
          onChange={patch => patchQuestion(index, patch)}
          onClone={() => cloneQuestion(index)}
          onRestore={() => patchQuestion(index, {prompt: baseSample(row.sample).prompt, generic: false})}
          onDelete={() => setQuestions(config.questions.filter((_, i) => i !== index))}/>)}
      </div>
    </section>
  </>;
}
