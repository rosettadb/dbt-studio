/** Adding a tool's own Python API to the Python autocomplete. */
export { registerPythonCompletionContributor } from '../../renderer/lib/monaco/completions/pythonContributors';
export type {
  PythonCompletionContributor,
  PythonCompletionPosition,
} from '../../renderer/lib/monaco/completions/pythonContributors';
