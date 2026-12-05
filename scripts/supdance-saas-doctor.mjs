#!/usr/bin/env node
// Run with Node >= 22.23: node --experimental-strip-types scripts/supdance-saas-doctor.mjs
// Pass an env file with Node's --env-file flag. Never print process.env.
import {
  getSupdanceConnectableProviders,
  getSupdanceSaasConfigurationIssues,
  isSupdanceOperatorSetup,
  isSupdanceSaasEnabled,
} from '../libraries/helpers/src/configuration/supdance-saas.configuration.ts';

const issues = getSupdanceSaasConfigurationIssues();
console.log(
  JSON.stringify(
    {
      mode: isSupdanceSaasEnabled() ? 'saas' : 'self-hosted',
      configurationReady: issues.length === 0,
      operatorSetup: isSupdanceOperatorSetup(),
      managedProviders: isSupdanceSaasEnabled()
        ? getSupdanceConnectableProviders()
        : [],
      liveCredentialsVerified: false,
      platformApprovalsVerified: false,
      issues,
    },
    null,
    2
  )
);
if (issues.length) process.exitCode = 1;
