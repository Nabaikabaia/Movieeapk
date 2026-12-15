import React, { useEffect, useState } from 'react';
import { Modal, Platform, Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '@/hooks/useColors';
import type { DownloadItem } from '@/lib/Downloads';
import { getCompletedLocalFileUris } from '@/lib/downloadSharing';

type Props = {
  items: DownloadItem[];
  visible: boolean;
  onClose: () => void;
  onDelete: () => void;
  onShare: () => void;
  onExport: () => void;
};

export default function DownloadSelectionSheet({ items, visible, onClose, onDelete, onShare, onExport }: Props) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const shareableCount = getCompletedLocalFileUris(items, Platform.OS).length;
  const incompleteCount = Math.max(0, items.length - shareableCount);

  useEffect(() => {
    setConfirmingDelete(false);
  }, [visible, items.map((item) => item.id).join('|')]);

  if (!visible || items.length === 0) return null;

  const perform = (action: () => void) => {
    onClose();
    action();
  };

  return (
    <Modal transparent visible={visible} animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,.62)' }}>
        <Pressable
          style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close selected download actions"
          testID="bulk-download-actions-backdrop"
        />
        <View
          accessibilityViewIsModal
          testID="bulk-download-action-sheet"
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
          {confirmingDelete ? (
            <>
              <View style={{ alignItems: 'center', paddingHorizontal: 14, paddingTop: 4, paddingBottom: 16 }}>
                <View style={{ width: 52, height: 52, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: `${colors.destructive}18` }}>
                  <Ionicons name="trash-outline" size={23} color={colors.destructive} />
                </View>
                <Text style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 17, marginTop: 13 }}>
                  Delete {items.length} selected download{items.length === 1 ? '' : 's'}?
                </Text>
                <Text style={{ color: colors.mutedForeground, fontSize: 12, lineHeight: 18, textAlign: 'center', marginTop: 6 }}>
                  Saved files will be removed, and any selected transfers will be stopped. This cannot be undone.
                </Text>
              </View>
              <View style={{ flexDirection: 'row', gap: 9 }}>
                <Pressable
                  onPress={() => setConfirmingDelete(false)}
                  accessibilityRole="button"
                  testID="keep-selected-downloads"
                  style={{ flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 15, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}
                >
                  <Text style={{ color: colors.foreground, fontFamily: 'Outfit_600SemiBold', fontSize: 13 }}>Keep downloads</Text>
                </Pressable>
                <Pressable
                  onPress={() => perform(onDelete)}
                  accessibilityRole="button"
                  accessibilityLabel={`Delete ${items.length} selected downloads`}
                  testID="confirm-delete-selected-downloads"
                  style={{ flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 15, backgroundColor: colors.destructive }}
                >
                  <Text style={{ color: '#fff', fontFamily: 'Outfit_700Bold', fontSize: 13 }}>Delete {items.length}</Text>
                </Pressable>
              </View>
            </>
          ) : (
            <>
              <View style={{ paddingHorizontal: 3, marginBottom: 10 }}>
                <Text style={{ color: colors.primary, fontFamily: 'Outfit_700Bold', fontSize: 9, letterSpacing: 1.5 }}>SELECTED DOWNLOADS</Text>
                <Text style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 18, marginTop: 4 }}>
                  {items.length} selected
                </Text>
                <Text style={{ color: colors.mutedForeground, fontSize: 11, lineHeight: 16, marginTop: 4 }}>
                  {shareableCount} completed file{shareableCount === 1 ? '' : 's'} ready to export or share
                  {incompleteCount ? ` · ${incompleteCount} incomplete file${incompleteCount === 1 ? '' : 's'} cannot be exported or shared yet` : ''}
                </Text>
              </View>
              <Pressable
                onPress={() => perform(onExport)}
                disabled={shareableCount === 0}
                accessibilityRole="button"
                accessibilityState={{ disabled: shareableCount === 0 }}
                accessibilityLabel={`Export ${shareableCount} completed downloads`}
                testID="bulk-export-downloads"
                style={({ pressed }) => ({
                  minHeight: 58,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 12,
                  paddingHorizontal: 10,
                  borderRadius: 15,
                  opacity: shareableCount === 0 ? 0.42 : 1,
                  backgroundColor: pressed ? colors.secondary : 'transparent',
                })}
              >
                <View style={{ width: 38, height: 38, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.secondary }}>
                  <Ionicons name="download-outline" size={18} color={colors.foreground} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.foreground, fontFamily: 'Outfit_600SemiBold', fontSize: 13 }}>
                    Export completed files
                  </Text>
                  <Text style={{ color: colors.mutedForeground, fontSize: 10, marginTop: 3 }}>
                    Save selected videos to your Android library
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
              </Pressable>
              <Pressable
                onPress={() => perform(onShare)}
                disabled={shareableCount === 0}
                accessibilityRole="button"
                accessibilityState={{ disabled: shareableCount === 0 }}
                accessibilityLabel={`Share ${shareableCount} completed downloads`}
                testID="bulk-share-downloads"
                style={({ pressed }) => ({
                  minHeight: 58,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 12,
                  paddingHorizontal: 10,
                  borderRadius: 15,
                  opacity: shareableCount === 0 ? 0.42 : 1,
                  backgroundColor: pressed ? colors.secondary : 'transparent',
                })}
              >
                <View style={{ width: 38, height: 38, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.secondary }}>
                  <Ionicons name="share-outline" size={18} color={colors.foreground} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.foreground, fontFamily: 'Outfit_600SemiBold', fontSize: 13 }}>
                    Share completed files
                  </Text>
                  <Text style={{ color: colors.mutedForeground, fontSize: 10, marginTop: 3 }}>
                    {shareableCount > 1 ? 'Send the selected videos together' : 'Send one saved video to another app'}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
              </Pressable>
              <Pressable
                onPress={() => setConfirmingDelete(true)}
                accessibilityRole="button"
                accessibilityLabel={`Delete ${items.length} selected downloads`}
                testID="bulk-delete-downloads"
                style={({ pressed }) => ({
                  minHeight: 58,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 12,
                  paddingHorizontal: 10,
                  borderRadius: 15,
                  backgroundColor: pressed ? `${colors.destructive}14` : 'transparent',
                })}
              >
                <View style={{ width: 38, height: 38, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: `${colors.destructive}18` }}>
                  <Ionicons name="trash-outline" size={18} color={colors.destructive} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.destructive, fontFamily: 'Outfit_600SemiBold', fontSize: 13 }}>
                    Delete selected
                  </Text>
                  <Text style={{ color: colors.mutedForeground, fontSize: 10, marginTop: 3 }}>
                    Stop active transfers and remove their saved files
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
              </Pressable>
              <Pressable
                onPress={onClose}
                accessibilityRole="button"
                testID="close-bulk-download-actions"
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
