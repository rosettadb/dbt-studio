import React from 'react';
import { Editor } from '../editor';
import { useTabs } from '../../context/TabsProvider';
import { useRefreshProjectFiles } from '../../hooks/useRefreshProjectFiles';
import type { FileViewDefinition, FileViewProps } from './types';

type EditorProps = React.ComponentProps<typeof Editor>;

type EditorTabsProps = Pick<FileViewProps, 'project'> &
  /**
   * What a view of a kind of SQL file adds to the plain editor (dbt SQL in
   * the dbt extension: Jinja, the Execute code lenses, its buttons).
   */
  Partial<
    Pick<
      EditorProps,
      | 'sqlLanguage'
      | 'onExecuteQuery'
      | 'onExecuteCte'
      | 'extraActions'
      | 'editorRef'
      | 'succeededStatement'
      | 'showRunArrows'
    >
  >;

// Monaco over the whole tab list (one model per tab, the active one shown).
// Exported separately so the empty-workspace state can still mount the
// drag-and-drop target without an active tab, and so a view of an
// extension can show the same editor with its own additions.
export const EditorTabs: React.FC<EditorTabsProps> = ({
  project,
  // Plain SQL: no Jinja, and without the handlers the editor registers no
  // Execute code lenses.
  sqlLanguage = 'sql',
  onExecuteQuery,
  onExecuteCte,
  extraActions,
  editorRef,
  succeededStatement,
  showRunArrows,
}) => {
  const {
    tabs,
    activeTabId,
    updateTabContent,
    markTabSaved,
    setTabError,
    openFile,
    togglePreview,
    revealPosition,
    clearRevealPosition,
  } = useTabs();
  const refreshProjectFiles = useRefreshProjectFiles();

  return (
    <Editor
      projectId={project.id}
      projectPath={project.path}
      tabs={tabs}
      activeTabId={activeTabId}
      onTabContentChange={updateTabContent}
      onTabSaved={markTabSaved}
      onTabError={setTabError}
      onGitStatusRefresh={refreshProjectFiles}
      onOpenFile={openFile}
      onTogglePreviewTab={togglePreview}
      sqlLanguage={sqlLanguage}
      onExecuteQuery={onExecuteQuery}
      onExecuteCte={onExecuteCte}
      revealPosition={revealPosition}
      onRevealHandled={clearRevealPosition}
      extraActions={extraActions}
      editorRef={editorRef}
      succeededStatement={succeededStatement}
      showRunArrows={showRunArrows}
    />
  );
};

const CodeFileView: React.FC<FileViewProps> = ({ project }) => (
  <EditorTabs project={project} />
);

export const codeFileView: FileViewDefinition = {
  id: 'code',
  matches: () => true,
  Component: CodeFileView,
};
