import React from 'react';
import { Alert, Linking, Pressable, Text, View } from 'react-native';
import { useColors } from '@/hooks/useColors';

export const NABEES_TECH_CHANNEL_URL = 'https://whatsapp.com/channel/0029VawtjOXJpe8X3j3NCZ3j';

export default function NabeesTechFooter() {
  const colors = useColors();

  const openChannel = () => {
    void Linking.openURL(NABEES_TECH_CHANNEL_URL).catch(() => {
      Alert.alert('Could not open channel', 'Try again when you have an internet connection.');
    });
  };

  return (
    <View
      testID="nabees-tech-footer"
      style={{
        alignItems: 'center',
        marginTop: 27,
        paddingTop: 13,
        borderTopWidth: 1,
        borderTopColor: colors.border,
      }}
    >
      <View style={{ minHeight: 44, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: colors.mutedForeground, fontFamily: 'Outfit_500Medium', fontSize: 11 }}>
          Crafted by
        </Text>
        <Pressable
          onPress={openChannel}
          accessibilityRole="link"
          accessibilityLabel="Open Nabees Tech WhatsApp channel"
          accessibilityHint="Opens the Nabees Tech channel in WhatsApp."
          testID="nabees-tech-whatsapp-link"
          style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 5 }}
        >
          <Text style={{ color: colors.primary, fontFamily: 'Outfit_700Bold', fontSize: 11, textDecorationLine: 'underline' }}>
            Nabees Tech
          </Text>
        </Pressable>
      </View>
    </View>
  );
}
