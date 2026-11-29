import React from 'react';
import { Alert, Pressable, StyleSheet, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useColors } from '@/hooks/useColors';
import { canSetMatchStartAlert, Match } from '@/lib/sports';
import { showMatchAlertResult, useSportsMatchAlerts } from '@/lib/SportsMatchAlerts';

export default function MatchAlertButton({
  match,
  apiAvailable,
  compact = false,
}: {
  match: Match;
  apiAvailable: boolean;
  compact?: boolean;
}) {
  const colors = useColors();
  const { alerts, isReady, toggleMatchAlert } = useSportsMatchAlerts();
  const savedAlert = alerts[match.id];
  const enabled = !!savedAlert;
  const isUpcoming = canSetMatchStartAlert(match);

  const onPress = async () => {
    if (!enabled && !apiAvailable) {
      Alert.alert(
        'Live match data unavailable',
        'Reconnect and refresh the sports feed before saving an alert. The current match time may be out of date.',
      );
      return;
    }
    const result = await toggleMatchAlert(match);
    showMatchAlertResult(result);
  };

  return (
    <Pressable
      onPress={() => { void onPress(); }}
      disabled={!isReady || (!enabled && !isUpcoming)}
      accessibilityRole="button"
      accessibilityLabel={enabled ? `Remove start alert for ${match.home.name} versus ${match.away.name}` : `Set start alert for ${match.home.name} versus ${match.away.name}`}
      accessibilityState={{ selected: enabled, disabled: !isReady || (!enabled && !isUpcoming) }}
      testID={`sports-alert-${match.id}`}
      style={({ pressed }) => [
        styles.button,
        compact && styles.compactButton,
        {
          backgroundColor: enabled ? 'rgba(228,17,17,.12)' : colors.secondary,
          borderColor: enabled ? colors.primary : colors.border,
          opacity: pressed ? 0.74 : isReady && (enabled || isUpcoming) ? 1 : 0.48,
        },
      ]}
    >
      <Ionicons
        name={enabled ? 'notifications' : 'notifications-outline'}
        size={compact ? 14 : 15}
        color={enabled ? colors.primary : colors.mutedForeground}
      />
      <Text style={[styles.label, { color: enabled ? colors.primary : colors.foreground }]}>
        {enabled
          ? /postponed|delayed/i.test(savedAlert?.status || '') ? 'Waiting for time' : 'Alert set'
          : compact ? 'Alert' : 'Notify at start'}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 32,
    borderRadius: 11,
    borderWidth: 1,
    paddingHorizontal: 9,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  compactButton: { minHeight: 29, paddingHorizontal: 8, borderRadius: 10 },
  label: { fontFamily: 'Outfit_700Bold', fontSize: 9 },
});
