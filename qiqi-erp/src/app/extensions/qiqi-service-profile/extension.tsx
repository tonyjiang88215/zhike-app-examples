import React from 'react';
import { defineFrontendExtension } from '@77-zhike/app-sdk/client';
import { Badge, Widget } from '@77-zhike/app-sdk/ui';

function ServiceProfileWidget() {
  return <Widget.TextWidget>
    <Widget.Title>服务业经营画像</Widget.Title>
    <Widget.Text.Primary>经验型 · 规模化</Widget.Text.Primary>
    <Widget.Text.Secondary>定制交付 · 项目制经营</Widget.Text.Secondary>
    <Widget.Decoration><Badge color="grey">服务业</Badge></Widget.Decoration>
  </Widget.TextWidget>;
}

export default defineFrontendExtension({
  key: 'qiqi-service-profile',
  type: 'record-widget',
  label: '服务业经营画像',
  objects: ['accounts'],
  Widget: ServiceProfileWidget,
});
