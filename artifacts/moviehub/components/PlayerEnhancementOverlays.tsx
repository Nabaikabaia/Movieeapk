import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

type SwipeFeedbackOverlayProps = {
  visible: boolean;
  type: 'brightness' | 'volume';
  percent?: number;
  limitationNote?: string;
};

type RotateToLandscapeButtonProps = {
  isPortrait: boolean;
  isLandscapeLocked?: boolean;
  onPress: () => void;
};

export function SwipeFeedbackOverlay({
  visible,
  type,
  percent,
  limitationNote,
}: SwipeFeedbackOverlayProps) {
  if (!visible) return null;

  const available = Number.isFinite(percent);
  const value = available ? Math.max(0, Math.min(100, Math.round(percent || 0))) : 0;
  const isBrightness = type === 'brightness';
  const label = isBrightness ? 'Brightness' : 'Volume';

  return (
    <View
      pointerEvents="none"
      accessible
      accessibilityRole="text"
      accessibilityLabel={`${label}, ${available ? `${value} percent` : 'unavailable'}${limitationNote ? `. ${limitationNote}` : ''}`}
      accessibilityLiveRegion="polite"
      style={styles.feedbackPosition}
    >
      <View style={styles.feedbackCard}>
        <View style={styles.feedbackTopline}>
          <Ionicons
            name={isBrightness ? 'sunny' : 'volume-high'}
            size={19}
            color="#fff8f5"
            accessible={false}
          />
          <Text style={styles.feedbackLabel}>{label}</Text>
           <Text style={styles.feedbackPercent}>{available ? `${value}%` : 'Unavailable'}</Text>
        </View>
        <View
          accessible={false}
          style={styles.track}
        >
          <View style={[styles.fill, { width: `${value}%` }]} />
        </View>
        {limitationNote ? (
          <Text style={styles.limitationNote}>{limitationNote}</Text>
        ) : null}
      </View>
    </View>
  );
}

export function RotateToLandscapeButton({
  isPortrait,
  isLandscapeLocked = false,
  onPress,
}: RotateToLandscapeButtonProps) {
  if (!isPortrait && !isLandscapeLocked) return null;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={isPortrait ? 'Rotate to landscape' : 'Return to portrait orientation'}
      accessibilityHint={isPortrait ? 'Switch the video player to landscape orientation' : 'Restore the previous screen orientation'}
      onPress={onPress}
      hitSlop={8}
      style={({ pressed }) => [styles.rotateButton, pressed && styles.rotateButtonPressed]}
    >
      <Ionicons name={isPortrait ? 'phone-landscape-outline' : 'phone-portrait-outline'} size={19} color="#fff8f5" accessible={false} />
      <Text style={styles.rotateLabel}>{isPortrait ? 'Rotate' : 'Portrait'}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  feedbackPosition: {
    position: 'absolute',
    top: '50%',
    left: 0,
    right: 0,
    alignItems: 'center',
    transform: [{ translateY: -44 }],
  },
  feedbackCard: {
    minWidth: 150,
    maxWidth: 230,
    paddingHorizontal: 17,
    paddingVertical: 14,
    borderRadius: 18,
    backgroundColor: 'rgba(20, 16, 17, 0.94)',
    borderWidth: 1,
    borderColor: 'rgba(255, 248, 245, 0.12)',
  },
  feedbackTopline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  feedbackLabel: {
    flex: 1,
    color: '#d9ccca',
    fontFamily: 'Outfit_500Medium',
    fontSize: 13,
  },
  feedbackPercent: {
    color: '#fff8f5',
    fontFamily: 'Outfit_600SemiBold',
    fontSize: 16,
    fontVariant: ['tabular-nums'],
  },
  track: {
    height: 3,
    overflow: 'hidden',
    marginTop: 12,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 248, 245, 0.18)',
  },
  fill: {
    height: '100%',
    borderRadius: 2,
    backgroundColor: '#e0444b',
  },
  limitationNote: {
    marginTop: 9,
    color: '#c5b8b7',
    fontFamily: 'Outfit_400Regular',
    fontSize: 11,
    lineHeight: 15,
  },
  rotateButton: {
    minHeight: 42,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 14,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(255, 248, 245, 0.18)',
    backgroundColor: 'rgba(20, 16, 17, 0.92)',
  },
  rotateButtonPressed: {
    opacity: 0.76,
  },
  rotateLabel: {
    color: '#fff8f5',
    fontFamily: 'Outfit_600SemiBold',
    fontSize: 13,
  },
});
