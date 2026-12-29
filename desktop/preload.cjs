'use strict';

const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('sismaDesktop', {
  isDesktopApp: true,
  platform: process.platform,
});
