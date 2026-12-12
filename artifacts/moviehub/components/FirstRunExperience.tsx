import React, { useState } from 'react';
import {
  Pressable,
  ScrollView,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GENRES } from '@/lib/catalog';
import { useColors } from '@/hooks/useColors';

const MOVIES_WELCOME_IMAGE = require('../assets/images/welcome-movies.jpg');
const SPORTS_WELCOME_IMAGE = require('../assets/images/welcome-sports.jpg');
const LIVE_CHANNELS_WELCOME_IMAGE = require('../assets/images/welcome-live-channels.jpg');

type FirstRunExperienceProps = {
  selectedGenres: string[];
  onToggleGenre: (genre: string) => void;
  onFinish: () => void;
  onEnableDownloadAlerts: () => Promise<boolean>;
  downloadAlertsEnabled: boolean;
  requestingAlerts: boolean;
};

const INTRO_SCREENS = [
  {
    eyebrow: '01 / DISCOVER',
    title: 'Find your next\nfavourite.',
    description: 'Explore films and series picked for the nights you want to disappear into a story.',
    detail: 'MOVIES  ·  SERIES  ·  NEW FINDS',
    image: MOVIES_WELCOME_IMAGE,
  },
  {
    eyebrow: '02 / LIVE SPORTS',
    title: 'Stay for\nthe replay.',
    description: 'Catch the live moment, then revisit the highlights when it suits you.',
    detail: 'LIVE ACTION  ·  REPLAYS',
    image: SPORTS_WELCOME_IMAGE,
  },
  {
    eyebrow: '03 / PLUTO TV',
    title: 'A little live\nin your lineup.',
    description: 'Browse Pluto TV live channels and find something worth settling in for.',
    detail: 'PLUTO TV  ·  ALWAYS ON',
    image: LIVE_CHANNELS_WELCOME_IMAGE,
  },
];

const FLOW_LENGTH = INTRO_SCREENS.length + 2;

export default function FirstRunExperience({
  selectedGenres,
  onToggleGenre,
  onFinish,
  onEnableDownloadAlerts,
  downloadAlertsEnabled,
  requestingAlerts,
}: FirstRunExperienceProps) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { height: screenHeight, width: screenWidth } = useWindowDimensions();
  const compact = screenHeight < 720;
  const [step, setStep] = useState(0);
  const [alertMessage, setAlertMessage] = useState('');

  const isGenreStep = step === INTRO_SCREENS.length;
  const isPermissionStep = step === FLOW_LENGTH - 1;
  const intro = INTRO_SCREENS[step];
  const advance = () => setStep((current) => Math.min(current + 1, FLOW_LENGTH - 1));
  const goBack = () => setStep((current) => Math.max(current - 1, 0));

  const enableAlerts = async () => {
    setAlertMessage('');
    try {
      const enabled = await onEnableDownloadAlerts();
      setAlertMessage(
        enabled
          ? 'Quiet progress updates and a completion alert are enabled.'
          : 'No problem. You can turn alerts on later in Me.',
      );
    } catch {
      setAlertMessage('Alerts could not be enabled right now. You can try again later in Me.');
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      {intro ? (
        <>
          <Image
            source={intro.image}
            contentFit="cover"
            transition={260}
            accessible
            accessibilityLabel={`${intro.eyebrow}. ${intro.title.replace('\n', ' ')}. ${intro.description} ${intro.detail}.`}
            style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
          />
          <LinearGradient
            colors={['rgba(7,8,11,.22)', 'rgba(7,8,11,0)', 'rgba(7,8,11,.12)']}
            locations={[0, 0.52, 1]}
            style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
            pointerEvents="none"
          />
        </>
      ) : (
        <LinearGradient
          colors={[`${colors.primary}2B`, `${colors.background}00`]}
          start={{ x: 0.04, y: 0 }}
          end={{ x: 0.86, y: 0.68 }}
          style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 310 }}
          pointerEvents="none"
        />
      )}
      <View style={{ flex: 1, paddingTop: insets.top + (compact ? 4 : 9), paddingBottom: Math.max(8, insets.bottom + (compact ? 4 : 12)), paddingHorizontal: screenWidth < 360 ? 18 : 22 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 42 }}>
          {intro ? <View style={{ flex: 1 }} /> : (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
              <View style={{ width: 30, height: 30, borderRadius: 10, backgroundColor: `${colors.primary}29`, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="play" size={14} color={colors.primary} />
              </View>
              <Text style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 15, letterSpacing: 0.2 }}>Nabees <Text style={{ color: colors.primary }}>Moviehub</Text></Text>
            </View>
          )}
          {intro ? (
            <View style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 12, backgroundColor: 'rgba(5,7,10,.72)', borderWidth: 1, borderColor: 'rgba(255,255,255,.24)' }}>
              <Text style={{ color: 'white', fontFamily: 'Outfit_600SemiBold', fontSize: 11, letterSpacing: 1 }}>
                {String(step + 1).padStart(2, '0')} <Text style={{ color: 'rgba(255,255,255,.6)' }}>/</Text> {String(FLOW_LENGTH).padStart(2, '0')}
              </Text>
            </View>
          ) : (
            <Text style={{ color: colors.mutedForeground, fontFamily: 'Outfit_500Medium', fontSize: 11, letterSpacing: 1 }}>
              {String(step + 1).padStart(2, '0')} <Text style={{ color: colors.border }}>/</Text> {String(FLOW_LENGTH).padStart(2, '0')}
            </Text>
          )}
        </View>

        <View style={{ height: 3, flexDirection: 'row', gap: 5, marginTop: 12 }}>
          {Array.from({ length: FLOW_LENGTH }, (_, index) => (
            <View key={index} style={{ flex: 1, borderRadius: 4, overflow: 'hidden', backgroundColor: intro ? 'rgba(5,7,10,.58)' : colors.secondary }}>
              {index <= step ? <View style={{ flex: 1, backgroundColor: index === step ? colors.primary : `${colors.primary}8F` }} /> : null}
            </View>
          ))}
        </View>

        {intro ? (
          <View key={step} style={{ flex: 1 }} />
        ) : isGenreStep ? (
          <Animated.View key="genres" entering={FadeInDown.duration(340)} style={{ flex: 1, paddingTop: compact ? 16 : 26 }}>
            <Text style={{ color: colors.primary, fontFamily: 'Outfit_600SemiBold', fontSize: 10, letterSpacing: 2.2 }}>MAKE IT YOURS</Text>
            <Text style={{ color: colors.foreground, fontFamily: 'Outfit_800ExtraBold', fontSize: compact ? 28 : 32, lineHeight: compact ? 33 : 37, marginTop: 10 }}>What are you{'\n'}in the mood for?</Text>
            <Text style={{ color: colors.mutedForeground, fontFamily: 'Outfit_400Regular', fontSize: 13, lineHeight: 19, marginTop: 8, marginBottom: compact ? 12 : 21 }}>Choose a few. Your picks shape what shows up on Home.</Text>
            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ flexDirection: 'row', flexWrap: 'wrap', alignContent: 'flex-start', gap: 8, paddingBottom: 12 }}
              style={{ flex: 1 }}
            >
              {GENRES.map((genre) => {
                const selected = selectedGenres.includes(genre.slug);
                return (
                  <Pressable
                    key={genre.slug}
                    onPress={() => onToggleGenre(genre.slug)}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: selected }}
                    accessibilityLabel={`${genre.label}${selected ? ', selected' : ''}`}
                    testID={`first-run-genre-${genre.slug}`}
                    style={({ pressed }) => ({
                      minHeight: compact ? 41 : 45,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 7,
                      paddingHorizontal: 14,
                      borderRadius: 17,
                      backgroundColor: selected ? `${colors.primary}26` : colors.card,
                      borderWidth: 1,
                      borderColor: selected ? colors.primary : colors.border,
                      opacity: pressed ? 0.78 : 1,
                      transform: [{ scale: pressed ? 0.97 : 1 }],
                    })}
                  >
                    {selected ? <Ionicons name="checkmark" size={14} color={colors.primary} /> : null}
                    <Text style={{ color: selected ? colors.foreground : colors.mutedForeground, fontFamily: 'Outfit_600SemiBold', fontSize: 13 }}>{genre.label}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>
            <Text style={{ color: colors.mutedForeground, fontFamily: 'Outfit_400Regular', fontSize: 11, marginTop: 10 }}>{selectedGenres.length ? `${selectedGenres.length} selected` : 'You can change these any time in Me.'}</Text>
          </Animated.View>
        ) : (
          <Animated.View key="permission" entering={FadeInDown.duration(340)} style={{ flex: 1, justifyContent: 'center', paddingBottom: 12 }}>
            <View style={{ width: 68, height: 68, borderRadius: 23, backgroundColor: `${colors.primary}21`, borderWidth: 1, borderColor: `${colors.primary}40`, alignItems: 'center', justifyContent: 'center', marginBottom: 23 }}>
              <Ionicons name="download-outline" size={30} color={colors.primary} />
            </View>
            <Text style={{ color: colors.primary, fontFamily: 'Outfit_600SemiBold', fontSize: 10, letterSpacing: 2.2 }}>READY WHEN YOU ARE</Text>
            <Text style={{ color: colors.foreground, fontFamily: 'Outfit_800ExtraBold', fontSize: compact ? 28 : 31, lineHeight: compact ? 33 : 37, marginTop: 9 }}>Take it offline.</Text>
            <Text style={{ color: colors.mutedForeground, fontFamily: 'Outfit_400Regular', fontSize: 14, lineHeight: 21, marginTop: 10, marginBottom: 22 }}>
              On Android, background transfers keep running while Moviehub is in the background.
            </Text>
            <View style={{ borderRadius: 19, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(255,255,255,.11)' }}>
              <LinearGradient colors={['rgba(255,255,255,.075)', 'rgba(255,255,255,.025)']} style={{ padding: 16, flexDirection: 'row', gap: 12, alignItems: 'flex-start' }}>
                <View style={{ width: 32, height: 32, borderRadius: 11, backgroundColor: `${colors.primary}21`, alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name="notifications-outline" size={17} color={colors.primary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.foreground, fontFamily: 'Outfit_600SemiBold', fontSize: 13 }}>Download alerts are optional</Text>
                  <Text style={{ color: colors.mutedForeground, fontFamily: 'Outfit_400Regular', fontSize: 11, lineHeight: 16, marginTop: 5 }}>
                    Notifications show quiet progress updates and tell you when a download finishes. They do not control whether transfers keep running.
                  </Text>
                </View>
              </LinearGradient>
            </View>
            {alertMessage ? <Text accessibilityLiveRegion="polite" style={{ color: downloadAlertsEnabled ? colors.primary : colors.mutedForeground, fontFamily: 'Outfit_500Medium', fontSize: 11, lineHeight: 16, marginTop: 12 }}>{alertMessage}</Text> : null}
          </Animated.View>
        )}

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9, paddingTop: compact ? 7 : 12 }}>
          {step > 0 ? (
            <Pressable
              onPress={goBack}
              accessibilityRole="button"
              accessibilityLabel="Go back"
              testID="first-run-back"
              hitSlop={8}
              style={({ pressed }) => ({ width: compact ? 48 : 54, height: compact ? 48 : 54, borderRadius: 17, borderWidth: 1, borderColor: intro ? 'rgba(255,255,255,.32)' : colors.border, backgroundColor: intro ? 'rgba(5,7,10,.72)' : colors.card, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.72 : 1 })}
            >
              <Ionicons name="arrow-back" size={20} color={colors.foreground} />
            </Pressable>
          ) : null}

          {isPermissionStep ? (
            <Pressable
              onPress={() => void enableAlerts()}
              disabled={requestingAlerts || downloadAlertsEnabled}
              accessibilityRole="button"
              accessibilityLabel={downloadAlertsEnabled ? 'Download alerts enabled' : requestingAlerts ? 'Requesting notification permission' : 'Enable download alerts'}
              testID="first-run-enable-alerts"
              style={({ pressed }) => ({ flex: 1, minHeight: compact ? 48 : 54, borderRadius: 17, borderWidth: 1, borderColor: downloadAlertsEnabled ? `${colors.primary}6B` : colors.border, backgroundColor: downloadAlertsEnabled ? `${colors.primary}21` : colors.card, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, opacity: pressed ? 0.76 : requestingAlerts ? 0.64 : 1 })}
            >
              <Ionicons name={downloadAlertsEnabled ? 'checkmark-circle-outline' : 'notifications-outline'} size={18} color={downloadAlertsEnabled ? colors.primary : colors.foreground} />
              <Text style={{ color: colors.foreground, fontFamily: 'Outfit_600SemiBold', fontSize: 13 }}>{downloadAlertsEnabled ? 'Alerts enabled' : requestingAlerts ? 'Requesting…' : 'Enable alerts'}</Text>
            </Pressable>
          ) : (
            <View style={{ flex: 1 }} />
          )}

          <Pressable
            onPress={isPermissionStep ? onFinish : advance}
            accessibilityRole="button"
            accessibilityLabel={isPermissionStep ? 'Finish setup' : 'Next'}
            testID={isPermissionStep ? 'first-run-finish' : 'first-run-next'}
            style={({ pressed }) => ({ minWidth: isPermissionStep ? 108 : 132, height: compact ? 48 : 54, paddingHorizontal: 17, borderRadius: 17, backgroundColor: colors.primary, borderWidth: intro ? 1 : 0, borderColor: intro ? 'rgba(255,255,255,.28)' : 'transparent', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, opacity: pressed ? 0.84 : 1, transform: [{ scale: pressed ? 0.98 : 1 }] })}
          >
            <Text style={{ color: colors.primaryForeground, fontFamily: 'Outfit_700Bold', fontSize: 14 }}>{isPermissionStep ? 'Finish' : 'Next'}</Text>
            <Ionicons name={isPermissionStep ? 'checkmark' : 'arrow-forward'} size={17} color={colors.primaryForeground} />
          </Pressable>
        </View>
        {isPermissionStep ? (
          <Pressable
            onPress={onFinish}
            accessibilityRole="button"
            accessibilityLabel="Skip alerts and finish setup"
            testID="first-run-skip-alerts"
            hitSlop={8}
            style={({ pressed }) => ({ alignSelf: 'center', paddingVertical: 11, paddingHorizontal: 16, opacity: pressed ? 0.6 : 1 })}
          >
            <Text style={{ color: colors.mutedForeground, fontFamily: 'Outfit_500Medium', fontSize: 12 }}>Not now — finish without alerts</Text>
          </Pressable>
        ) : (
          <View style={{ height: compact ? 18 : 38 }} />
        )}
      </View>
    </View>
  );
}
