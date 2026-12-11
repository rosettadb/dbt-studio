import React from 'react';
import { Box, Tab, Tabs } from '@mui/material';
import { SkillsTab } from '../settings/SkillsTab';
import { MCPServersTab } from '../settings/MCPServersTab';
import { ExtensionsSettings } from '../settings/ExtensionsSettings';
import { settingsTabsSx } from '../settings/SettingsLayout';
import {
  Container,
  Description,
  StyledForm,
  Title,
} from '../../screens/settings/styles';

const TABS = ['Skills', 'MCP Servers', 'Extensions'] as const;
type PluginsTab = (typeof TABS)[number];

/**
 * What the assistant is extended with, in one page of the AI workspace:
 * its skills, the MCP servers it can call, and the extensions of Studio.
 * Each tab is the page the settings have for it, so what is installed,
 * switched or removed here is the same thing as there.
 */
export const PluginsPage: React.FC = () => {
  const [tab, setTab] = React.useState<PluginsTab>('Skills');

  return (
    <Container>
      {/* The settings' page frame, without being a form. */}
      <StyledForm as="div">
        <div>
          <Title>Plugins</Title>
          <Description>
            Skills, MCP servers and extensions the assistant works with.
          </Description>
        </div>
        <Box sx={{ maxWidth: 820 }}>
          <Tabs
            value={tab}
            onChange={(_event, next) => setTab(next as PluginsTab)}
            sx={{ ...settingsTabsSx, mb: 2.25 }}
          >
            {TABS.map((name) => (
              <Tab key={name} label={name} value={name} />
            ))}
          </Tabs>
          {tab === 'Skills' && <SkillsTab />}
          {tab === 'MCP Servers' && <MCPServersTab />}
          {tab === 'Extensions' && <ExtensionsSettings />}
        </Box>
      </StyledForm>
    </Container>
  );
};
