import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet } from 'react-native';

import { radius, spacing, useTheme } from '@/theme';

import { Text } from './text';

interface DialogProps {
  isOpen: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}

/** A panel over the current screen. Tapping outside it, or Back on Android, closes it. */
export function Dialog({ isOpen, title, onClose, children }: DialogProps) {
  const { colors } = useTheme();
  return (
    <Modal visible={isOpen} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.fill}>
        <Pressable accessibilityLabel="Close" accessibilityRole="button" onPress={onClose} style={styles.backdrop} />
        <ScrollView
          style={[styles.panel, { backgroundColor: colors.surface, borderColor: colors.outlineSoft }]}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          accessibilityViewIsModal
        >
          <Text variant="heading">{title}</Text>
          {children}
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, justifyContent: 'center', padding: spacing.lg },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0, 0, 0, 0.6)' },
  panel: { flexGrow: 0, maxHeight: '85%', borderWidth: 1, borderRadius: radius.lg },
  content: { padding: spacing.lg, gap: spacing.md },
});
