import React from 'react';
import {
  defineFrontendExtension,
  showDialog,
  showToast,
} from '@77-zhike/app-sdk/client';
import { preprojectFeedback } from '../../preproject-feedback.js';
import { PreprojectDialog } from '../../preproject-ui.js';
import { readProjectCostSnapshot } from '../../project-cost-query.js';

export default defineFrontendExtension({
  key: 'qiqi-opportunity-preproject-action',
  type: 'record-action',
  label: '预立项',
  icon: 'folder-plus',
  objects: ['opportunities'],
  async onTrigger({ object, recordId }) {
    try {
      await showDialog({
        title: '预立项',
        Dialog: props => <PreprojectDialog {...props} recordId={recordId}
          onCreated={project => { void showToast({
            tone: 'success', message: `预立项 ${project.code} 已保存为企企草稿。`,
          }); void readProjectCostSnapshot({ object, recordId, forceRefresh: true }).catch(() => {}); }} />,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message !== 'runtime_external_navigation_cancelled') {
        await showToast({ tone: 'error', message: preprojectFeedback(error) });
      }
    }
  },
});
