import React, { useEffect, useState } from 'react';
import { Modal, Platform, Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '@/hooks/useColors';
import type { DownloadItem } from '@/lib/Downloads';

type Props = {
  item: DownloadItem | null;
  visible: boolean;
  onClose: () => void;
  onDelete: (item: DownloadItem) => void;
  onCancel?: (item: DownloadItem) => void;
  onShare?: (item: DownloadItem) => void;
  onSave?: (item: DownloadItem) => void;
};

type ActionProps = {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  detail: string;
  destructive?: boolean;
  testID: string;
  onPress: () => void;
};

function ActionRow({ icon, label, detail, destructive, testID, onPress }: ActionProps) {
  const colors = useColors();
  const color = destructive ? colors.destructive : colors.foreground;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      testID={testID}
      style={({ pressed }) => ({
        minHeight: 58,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingHorizontal: 10,
        borderRadius: 15,
        backgroundColor: pressed ? colors.secondary : 'transparent',
      })}
    >
      <View style={{
        width: 38,
        height: 38,
        borderRadius: 13,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: destructive ? `${colors.destructive}18` : colors.secondary,
      }}>
        <Ionicons name={icon} size={18} color={color} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ color, fontFamily: 'Outfit_600SemiBold', fontSize: 13 }}>{label}</Text>
        <Text style={{ color: colors.mutedForeground, fontSize: 10, marginTop: 3 }}>{detail}</Text>
      </View>
      {!destructive ? <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} /> : null}
    </Pressable>
  );
}

export default function DownloadActionSheet({
  item,
  visible,
  onClose,
  onDelete,
  onCancel,
  onShare,
  onSave,
}: Props) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [confirmingAction, setConfirmingAction] = useState<'delete' | 'cancel' | null>(null);

  useEffect(() => {
    setConfirmingAction(null);
  }, [item?.id, visible]);

  if (!item) return null;

  const perform = (action?: (value: DownloadItem) => void) => {
    onClose();
    action?.(item);
  };

  return (
    <Modal
      transparent
      visible={visible}
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,.62)' }}>
        <Pressable
          style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close download actions"
          testID="download-actions-backdrop"
        />
        <View
          accessibilityViewIsModal
          testID="download-action-sheet"
          style={{
            marginHorizontal: 10,
            marginBottom: Math.max(insets.bottom, 10),
            paddingHorizontal: 16,
            paddingTop: 13,
            paddingBottom: 12,
            borderRadius: 25,
            borderWidth: 1,
            borderColor: colors.border,
            backgroundColor: colors.background,
          }}
        >
          <View style={{ alignItems: 'center', marginBottom: 14 }}>
            <View style={{ width: 36, height: 4, borderRadius: 3, backgroundColor: colors.mutedForeground, opacity: 0.5 }} />
          </View>
          {confirmingAction ? (
            <>
              <View style={{ alignItems: 'center', paddingHorizontal: 16, paddingTop: 4, paddingBottom: 16 }}>
                <View style={{ width: 52, height: 52, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: `${colors.destructive}18` }}>
                  <Ionicons name={confirmingAction === 'delete' ? 'trash-outline' : 'close-circle-outline'} size={23} color={colors.destructive} />
                </View>
                <Text style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 17, marginTop: 13 }}>
                  {confirmingAction === 'delete' ? 'Delete this download?' : 'Cancel this download?'}
                </Text>
                <Text numberOfLines={2} style={{ color: colors.mutedForeground, fontSize: 12, lineHeight: 18, textAlign: 'center', marginTop: 6 }}>
                  {confirmingAction === 'delete'
                    ? `${item.title} and its saved file will be removed from this device.`
                    : `The partial file for ${item.title} will be removed. You can restart it later.`}
                </Text>
              </View>
              <View style={{ flexDirection: 'row', gap: 9 }}>
                <Pressable
                  onPress={() => setConfirmingAction(null)}
                  accessibilityRole="button"
                  testID="keep-download"
                  style={{ flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 15, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}
                >
                  <Text style={{ color: colors.foreground, fontFamily: 'Outfit_600SemiBold', fontSize: 13 }}>
                    {confirmingAction === 'delete' ? 'Keep download' : 'Keep downloading'}
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => perform(confirmingAction === 'delete' ? onDelete : onCancel)}
                  accessibilityRole="button"
                  accessibilityLabel={`${confirmingAction === 'delete' ? 'Delete' : 'Cancel'} ${item.title}`}
                  testID={confirmingAction === 'delete' ? 'confirm-delete-download' : 'confirm-cancel-download'}
                  style={{ flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 15, backgroundColor: colors.destructive }}
                >
                  <Text style={{ color: '#fff', fontFamily: 'Outfit_700Bold', fontSize: 13 }}>
                    {confirmingAction === 'delete' ? 'Delete' : 'Cancel download'}
                  </Text>
                </Pressable>
              </View>
            </>
          ) : (
            <>
              <View style={{ paddingHorizontal: 3, marginBottom: 10 }}>
                <Text style={{ color: colors.primary, fontFamily: 'Outfit_700Bold', fontSize: 9, letterSpacing: 1.5 }}>DOWNLOAD OPTIONS</Text>
                <Text numberOfLines={1} style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 17, marginTop: 4 }}>{item.title}</Text>
                <Text style={{ color: colors.mutedForeground, fontSize: 11, marginTop: 3 }}>
                  {item.state === 'complete' ? 'Saved for offline viewing' : item.error || `${Math.max(0, Math.round(item.bytes / 1024))} KB downloaded`}
                </Text>
              </View>
              {item.state === 'complete' && Platform.OS === 'android' && onShare ? (
                <ActionRow icon="share-outline" label="Share local video" detail="Send the saved file to another app" testID="action-share-download" onPress={() => perform(onShare)} />
              ) : null}
              {item.state === 'complete' && onSave ? (
                <ActionRow icon="download-outline" label="Export to device" detail="Save a copy to your Android video library" testID="action-save-download" onPress={() => perform(onSave)} />
              ) : null}
              {['downloading', 'paused', 'queued'].includes(item.state) && onCancel ? (
                <ActionRow
                  icon="close-circle-outline"
                  label="Cancel download"
                  detail="Stop the transfer and remove partial data"
                  destructive
                  testID="action-cancel-download"
                  onPress={() => setConfirmingAction('cancel')}
                />
              ) : null}
              <ActionRow
                icon="trash-outline"
                label="Delete download"
                detail="Remove this file from this device"
                destructive
                testID="action-delete-download"
                onPress={() => setConfirmingAction('delete')}
              />
              <Pressable
                onPress={onClose}
                accessibilityRole="button"
                testID="close-download-actions"
                style={{ minHeight: 45, alignItems: 'center', justifyContent: 'center', marginTop: 6, borderRadius: 14, backgroundColor: colors.card }}
              >
                <Text style={{ color: colors.mutedForeground, fontFamily: 'Outfit_600SemiBold', fontSize: 12 }}>Close</Text>
              </Pressable>
            </>
          )}
        </View>
      </View>
    </Modal>
  );
}
