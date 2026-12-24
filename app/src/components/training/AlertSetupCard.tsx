/** Shown on Training after an app update when rest alerts may not arrive on time (N-0079). */
import React, { useCallback, useEffect, useState } from 'react';
import { AppState, View } from 'react-native';
import { Button, Text, useTheme } from 'react-native-paper';
import { ActionCard } from '@/components/ui';
import { FeatureCardHeader } from '@/components/ui/FeatureCardHeader';
import { GuidedPreflightChecklist } from '@/components/training/SessionPreviewModal';
import { finishAlertSetupRecheck, recheckAlertSetupAfterUpdate } from '@/lib/training/alertSetupRecheck';
import { runGuidedPreflightFix } from '@/lib/training/guidedPreflight';
import type { GuidedPreflightFix, GuidedPreflightResult } from '@/lib/training/guidedPreflightModel';
import { logger } from '@/lib/logger';
import { useAppTheme } from '@/theme';

export default function AlertSetupCard() {
  const theme = useTheme();
  const appTheme = useAppTheme();
  const [result, setResult] = useState<GuidedPreflightResult | null>(null);

  const recheck = useCallback(() => {
    recheckAlertSetupAfterUpdate()
      .then(setResult)
      .catch((e) => {
        logger.warn('[ALERT_SETUP] check failed', e);
      });
  }, []);

  useEffect(() => {
    recheck();
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') recheck();
    });
    return () => sub.remove();
  }, [recheck]);

  const onFix = useCallback(
    (fix: GuidedPreflightFix) => {
      void runGuidedPreflightFix(fix).then(recheck);
    },
    [recheck],
  );

  const onNotNow = useCallback(() => {
    setResult(null);
    finishAlertSetupRecheck().catch((e) => {
      logger.warn('[ALERT_SETUP] save failed', e);
    });
  }, []);

  if (!result) return null;
  return (
    <View style={{ marginBottom: appTheme.spacing.lg }}>
      <ActionCard marginBottom={0}>
        <FeatureCardHeader icon="bell-alert-outline" title="Check your rest alerts" />
        <Text style={{ marginTop: appTheme.spacing.sm, color: theme.colors.onSurfaceVariant }}>
          Reclaim was updated. These settings decide whether rest alerts reach your phone and watch on time.
        </Text>
        <GuidedPreflightChecklist result={result} running={false} onFix={onFix} />
        <Button mode="text" compact onPress={onNotNow} style={{ alignSelf: 'flex-start' }}>
          Not now
        </Button>
      </ActionCard>
    </View>
  );
}
