// Mapping the architecture before a visual spec or tickets step: the stage
// it maps for is busy while it runs, and a model it gave that the server
// dropped is told on that stage, problem by problem. Everything comes from
// the run's turns: the server checked the model.
import type { MappedStep, SkillRun } from '../server/types.ts'

// What the rail says of a stage while the architecture is mapped for it.
export const MAPPING_LABEL = 'Mapping architecture'

// The visual step the run is mapping the architecture for now, if any.
export const mappingFor = (run: SkillRun): MappedStep | null => {
  const last = run.turns.at(-1)

  return run.state === 'working' && last?.step === 'map-architecture' && last.endedAt === null ? (last.mapsFor ?? null) : null
}

// Whether the run ever mapped, or is mapping, for `step`.
export const hasMappedFor = (run: SkillRun, step: MappedStep): boolean => run.turns.some(turn => turn.step === 'map-architecture' && turn.mapsFor === step)

// The problems of the model the last mapping for `step` gave, when the
// server dropped it; none when it was written, or there was no mapping.
const droppedFor = (run: SkillRun, step: MappedStep): string[] => run.turns.findLast(turn => turn.step === 'map-architecture' && turn.mapsFor === step)?.mapped?.problems ?? []

export function DroppedModel({ run, step }: { run: SkillRun; step: MappedStep }) {
  const problems = droppedFor(run, step)

  return (
    problems.length > 0 && (
      <div className="notice" role="alert">
        The architecture mapping gave no Architecture Model that could be used, so the {step === 'spec' ? 'spec goes' : 'tickets go'} on without diagrams:
        <ul>
          {problems.map(problem => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      </div>
    )
  )
}
