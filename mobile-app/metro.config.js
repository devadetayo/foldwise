const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const projectRoot = __dirname;
const appNodeModules = path.resolve(projectRoot, 'node_modules');
const atomattrRoot = path.resolve(projectRoot, 'atomattr');

const config = getDefaultConfig(projectRoot);

config.watchFolders = [projectRoot];

config.resolver = {
  ...config.resolver,
  nodeModulesPaths: [
    appNodeModules,
    path.resolve(atomattrRoot, 'node_modules'),
  ],
  extraNodeModules: {
    ...(config.resolver?.extraNodeModules || {}),
    atomattr: atomattrRoot,
    'pdf-lib': path.resolve(appNodeModules, 'pdf-lib/cjs/index.js'),
    react: path.resolve(appNodeModules, 'react'),
    'react-dom': path.resolve(appNodeModules, 'react-dom'),
    'react-native': path.resolve(appNodeModules, 'react-native'),
    'react-native-web': path.resolve(appNodeModules, 'react-native-web'),
  },
};

module.exports = config;
