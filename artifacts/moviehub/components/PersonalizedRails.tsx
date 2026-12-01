import React from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useColors } from '@/hooks/useColors';
import type { Movie } from '@/lib/providers';
import { Poster, RailSkeleton } from '@/lib/ui';

type WatchedRecommendation = {
  title: string;
  items: Movie[];
};

type PersonalizedRailsProps = {
  becauseYouWatched: WatchedRecommendation[];
  youMayLike: Movie[];
  dailyPick?: Movie;
  hiddenCount: number;
  loading: boolean;
  providerFailed: boolean;
  hasPersonalSignals: boolean;
  onMovie: (movie: Movie) => void;
  onHide: (movie: Movie) => void;
  onChooseGenres: () => void;
  onRetry: () => void;
};

function SectionHeading({
  title,
  reason,
}: {
  title: string;
  reason: string;
}) {
  const colors = useColors();

  return (
    <View style={{ paddingHorizontal: 20, marginBottom: 12 }}>
      <Text style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 19 }}>
        {title}
      </Text>
      <Text style={{ color: colors.mutedForeground, fontSize: 11, marginTop: 3, lineHeight: 16 }}>
        {reason}
      </Text>
    </View>
  );
}

function MovieSection({
  title,
  reason,
  items,
  onMovie,
  onHide,
}: {
  title: string;
  reason: string;
  items: Movie[];
  onMovie: (movie: Movie) => void;
  onHide: (movie: Movie) => void;
}) {
  if (!items.length) return null;

  return (
    <View style={{ marginTop: 25 }}>
      <SectionHeading title={title} reason={reason} />
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 20 }}
      >
        {items.map((movie, index) => (
          <View
            key={movie.subjectId || `${movie.title}-${index}`}
            style={{ width: 153, position: 'relative' }}
          >
            <Poster movie={movie} onPress={() => onMovie(movie)} />
            <Pressable
              onPress={() => onHide(movie)}
              accessibilityRole="button"
              accessibilityLabel={`Hide ${movie.title} from recommendations`}
              testID={`hide-recommendation-${movie.subjectId}`}
              hitSlop={5}
              style={({ pressed }) => ({
                position: 'absolute',
                top: 7,
                right: 20,
                width: 30,
                height: 30,
                borderRadius: 15,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: 'rgba(10,10,10,.82)',
                borderWidth: 1,
                borderColor: 'rgba(255,255,255,.28)',
                opacity: pressed ? 0.68 : 1,
              })}
            >
              <Ionicons name="eye-off-outline" size={16} color="#fff" />
            </Pressable>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

function PersonalizationNote() {
  const colors = useColors();

  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 7,
        marginHorizontal: 20,
        marginTop: 17,
      }}
    >
      <Ionicons name="phone-portrait-outline" size={13} color={colors.mutedForeground} />
      <Text style={{ flex: 1, color: colors.mutedForeground, fontSize: 10, lineHeight: 15 }}>
        Your watch history stays on this device.
      </Text>
    </View>
  );
}

function ChooseGenresCard({ onChooseGenres }: { onChooseGenres: () => void }) {
  const colors = useColors();

  return (
    <View
      style={{
        marginHorizontal: 16,
        marginTop: 24,
        padding: 17,
        borderRadius: 18,
        backgroundColor: colors.card,
        borderWidth: 1,
        borderColor: colors.border,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 13,
      }}
    >
      <View
        style={{
          width: 38,
          height: 38,
          borderRadius: 13,
          backgroundColor: colors.secondary,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Ionicons name="options-outline" size={19} color={colors.primary} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 14 }}>
          Make Moviehub yours
        </Text>
        <Text style={{ color: colors.mutedForeground, fontSize: 11, lineHeight: 16, marginTop: 3 }}>
          Choose a few genres to start shaping your picks.
        </Text>
      </View>
      <Pressable
        onPress={onChooseGenres}
        accessibilityRole="button"
        accessibilityLabel="Choose genres for recommendations"
        testID="personalized-choose-genres"
        style={({ pressed }) => ({
          borderRadius: 18,
          paddingHorizontal: 13,
          paddingVertical: 9,
          backgroundColor: colors.primary,
          opacity: pressed ? 0.82 : 1,
        })}
      >
        <Text style={{ color: colors.primaryForeground, fontFamily: 'Outfit_700Bold', fontSize: 11 }}>
          Choose
        </Text>
      </Pressable>
    </View>
  );
}

function RetryCard({
  onRetry,
  providerFailed,
}: {
  onRetry: () => void;
  providerFailed: boolean;
}) {
  const colors = useColors();

  return (
    <View
      style={{
        marginHorizontal: 17,
        marginTop: 24,
        padding: 16,
        borderRadius: 17,
        backgroundColor: colors.card,
        borderWidth: 1,
        borderColor: colors.border,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
      }}
    >
      <Ionicons name="cloud-offline-outline" size={21} color={colors.mutedForeground} />
      <View style={{ flex: 1 }}>
        <Text style={{ color: colors.foreground, fontFamily: 'Outfit_600SemiBold', fontSize: 12 }}>
          {providerFailed ? 'Your picks could not load' : 'No matches yet'}
        </Text>
        <Text style={{ color: colors.mutedForeground, fontSize: 10, lineHeight: 15, marginTop: 3 }}>
          {providerFailed
            ? 'Check your connection, then try again.'
            : 'Try again later for more catalog results.'}
        </Text>
      </View>
      <Pressable
        onPress={onRetry}
        accessibilityRole="button"
        accessibilityLabel="Retry loading recommendations"
        testID="personalized-retry"
        hitSlop={8}
        style={({ pressed }) => ({ padding: 5, opacity: pressed ? 0.65 : 1 })}
      >
        <Text style={{ color: colors.primary, fontFamily: 'Outfit_700Bold', fontSize: 11 }}>
          Try again
        </Text>
      </Pressable>
    </View>
  );
}

export function PersonalizedRails({
  becauseYouWatched,
  youMayLike,
  dailyPick,
  hiddenCount,
  loading,
  providerFailed,
  hasPersonalSignals,
  onMovie,
  onHide,
  onChooseGenres,
  onRetry,
}: PersonalizedRailsProps) {
  const colors = useColors();
  const watchedSections = becauseYouWatched.filter((section) => section.items.length > 0);
  const hasRecommendations = watchedSections.length > 0 || youMayLike.length > 0 || !!dailyPick;

  if (loading) {
    return (
      <View accessibilityLabel="Loading personalized recommendations" accessibilityLiveRegion="polite">
        <RailSkeleton title="Because you watched" />
        <RailSkeleton title="You may like" />
      </View>
    );
  }

  return (
    <View>
      {watchedSections.map((section, index) => (
        <MovieSection
          key={`${section.title}-${index}`}
          title={`Because you watched ${section.title}`}
          reason="Stories with a similar feel, selected from the catalog."
          items={section.items}
          onMovie={onMovie}
          onHide={onHide}
        />
      ))}

      <MovieSection
        title="You may like"
        reason="More to explore, guided by your interests."
        items={youMayLike}
        onMovie={onMovie}
        onHide={onHide}
      />

      {dailyPick ? (
        <MovieSection
          title="Today's pick"
          reason="One title to make choosing a little easier."
          items={[dailyPick]}
          onMovie={onMovie}
          onHide={onHide}
        />
      ) : null}

      {!hasRecommendations && !hasPersonalSignals ? (
        <ChooseGenresCard onChooseGenres={onChooseGenres} />
      ) : null}

      {!hasRecommendations && hasPersonalSignals && hiddenCount === 0 ? (
        <RetryCard onRetry={onRetry} providerFailed={providerFailed} />
      ) : null}

      {!hasRecommendations && hiddenCount > 0 ? (
        <View style={{ marginHorizontal: 18, marginTop: 24, padding: 15, borderRadius: 16, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, flexDirection: 'row', alignItems: 'center', gap: 11 }}>
          <Ionicons name="eye-off-outline" size={19} color={colors.mutedForeground} />
          <Text style={{ flex: 1, color: colors.mutedForeground, fontSize: 11, lineHeight: 16 }}>
            Your hidden titles are saved on this device. You can show them again from Me.
          </Text>
        </View>
      ) : null}

      <View
        style={{
          marginTop: 15,
          marginHorizontal: 20,
          paddingTop: 11,
          borderTopWidth: 1,
          borderTopColor: colors.border,
        }}
      >
        <PersonalizationNote />
      </View>
    </View>
  );
}
