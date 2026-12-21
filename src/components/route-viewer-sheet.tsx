import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { FOOT_RULE_LABELS, ROUTE_TYPE_LABELS } from '@/constants';
import {
  BoulderIcon,
  CheckIcon,
  ContrastIcon,
  EditIcon,
  HeartIcon,
  ImageIcon,
  RockWallIcon,
  ShareIcon,
} from '@/screens/shared/icons';
import type { RouteWithSteps } from '@/types/climbing';
import { formatRouteGrade } from '@/utils/font-grades';

const ITALIAN_SHORT_MONTHS = [
  'gen',
  'feb',
  'mar',
  'apr',
  'mag',
  'giu',
  'lug',
  'ago',
  'set',
  'ott',
  'nov',
  'dic',
] as const;

function formatItalianDateWithYear(isoDate: string): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    return '';
  }
  const day = parsed.getDate();
  const month = ITALIAN_SHORT_MONTHS[parsed.getMonth()];
  const year = parsed.getFullYear();
  return `${day} ${month} ${year}`;
}

export interface RouteViewerSheetProps {
  route: RouteWithSteps;
  gradeColor: string;
  dimmingEnabled: boolean;
  exporting: boolean;
  bottomInset: number;
  canGradeProject?: boolean;
  onOpenGradeProject?: () => void;
  onToggleCompleted: () => void;
  onToggleFavorite: () => void;
  onToggleDimming: () => void;
  onEdit: () => void;
  onExportPng: () => void;
  onShareJson: () => void;
}

export const RouteViewerSheet = React.memo(function RouteViewerSheet({
  route,
  gradeColor,
  dimmingEnabled,
  exporting,
  bottomInset,
  canGradeProject = false,
  onOpenGradeProject,
  onToggleCompleted,
  onToggleFavorite,
  onToggleDimming,
  onEdit,
  onExportPng,
  onShareJson,
}: RouteViewerSheetProps) {
  const showGradeAction = Boolean(canGradeProject && onOpenGradeProject);
  const gradeLabel = formatRouteGrade(
    route.gradeFont,
    route.secondaryGradeFont
  );
  const isCompleted = Boolean(route.isCompleted);
  const isFavorite = Boolean(route.isFavorite);
  const stepCount = route.steps.length;
  const metaLine = `${stepCount} ${stepCount === 1 ? 'presa' : 'prese'} · ${FOOT_RULE_LABELS[route.footRule]}`;
  const trimmedSetter = route.setterName?.trim() ?? '';
  const trimmedNotes = route.notes?.trim() ?? '';
  const createdDateLabel = formatItalianDateWithYear(route.createdAt);

  return (
    <View
      style={[
        styles.sheetContainer,
        { paddingBottom: Math.max(14, bottomInset + 6) },
      ]}
    >
      <View style={styles.grabHandle} />

      <View style={styles.gradeCard}>
        {showGradeAction ? (
          <Pressable
            onPress={onOpenGradeProject}
            hitSlop={4}
            accessibilityRole="button"
            accessibilityLabel={`Grada progetto (${gradeLabel})`}
            style={({ pressed }) => [
              styles.gradeBlock,
              styles.gradeBlockPressable,
              pressed && styles.buttonPressed,
            ]}
          >
            <Text
              style={[
                styles.gradeText,
                { fontSize: gradeLabel.length > 3 ? 19 : 26 },
              ]}
              numberOfLines={1}
            >
              {gradeLabel}
            </Text>
            <Text style={styles.gradeActionCaption} numberOfLines={1}>
              Grada
            </Text>
          </Pressable>
        ) : (
          <View style={styles.gradeBlock}>
            <Text
              style={[
                styles.gradeText,
                { fontSize: gradeLabel.length > 3 ? 20 : 28 },
              ]}
              numberOfLines={1}
            >
              {gradeLabel}
            </Text>
          </View>
        )}

        <View style={styles.gradeDivider} />

        <View style={styles.statusBlock}>
          <Text style={styles.statusPrimary} numberOfLines={1}>
            {isCompleted ? 'Chiuso' : 'Da chiudere'}
          </Text>
          <Text style={styles.statusMeta} numberOfLines={1}>
            {metaLine}
          </Text>
        </View>

        <Pressable
          onPress={onToggleCompleted}
          hitSlop={6}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: isCompleted }}
          accessibilityLabel={
            isCompleted ? 'Segna come non chiuso' : 'Segna come chiuso'
          }
          style={({ pressed }) => [
            styles.completedButton,
            isCompleted
              ? { backgroundColor: gradeColor }
              : styles.completedButtonIdle,
            pressed && styles.buttonPressed,
          ]}
        >
          <CheckIcon
            size={20}
            color={isCompleted ? '#FFFFFF' : '#CBD5E1'}
          />
        </Pressable>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.pillBar}
        contentContainerStyle={styles.pillBarContent}
      >
        {showGradeAction ? (
          <Pressable
            onPress={onOpenGradeProject}
            hitSlop={4}
            accessibilityRole="button"
            accessibilityLabel="Grada progetto"
            style={({ pressed }) => [
              styles.pillButton,
              styles.pillButtonGradeAction,
              pressed && styles.buttonPressed,
            ]}
          >
            <EditIcon size={17} color="#FFFFFF" />
            <Text style={[styles.pillLabel, styles.pillLabelGradeAction]}>
              Grada
            </Text>
          </Pressable>
        ) : null}

        <Pressable
          onPress={onToggleFavorite}
          hitSlop={4}
          accessibilityRole="button"
          accessibilityState={{ selected: isFavorite }}
          accessibilityLabel={
            isFavorite ? 'Rimuovi dai preferiti' : 'Aggiungi ai preferiti'
          }
          style={({ pressed }) => [
            styles.pillButton,
            isFavorite && styles.pillButtonFavoriteActive,
            pressed && styles.buttonPressed,
          ]}
        >
          <HeartIcon
            size={18}
            filled={isFavorite}
            color={isFavorite ? '#EC1C3E' : '#CBD5E1'}
          />
          <Text
            style={[styles.pillLabel, isFavorite && styles.pillLabelActive]}
          >
            Preferito
          </Text>
        </Pressable>

        <Pressable
          onPress={onToggleDimming}
          hitSlop={4}
          accessibilityRole="button"
          accessibilityState={{ selected: dimmingEnabled }}
          accessibilityLabel={
            dimmingEnabled
              ? 'Disattiva oscuramento muro'
              : 'Attiva oscuramento muro'
          }
          style={({ pressed }) => [
            styles.pillButton,
            dimmingEnabled && {
              borderColor: gradeColor,
              backgroundColor: `${gradeColor}24`,
            },
            pressed && styles.buttonPressed,
          ]}
        >
          <ContrastIcon
            size={18}
            color={dimmingEnabled ? gradeColor : '#CBD5E1'}
          />
          <Text
            style={[
              styles.pillLabel,
              dimmingEnabled && styles.pillLabelActive,
            ]}
          >
            Oscura muro
          </Text>
        </Pressable>

        <Pressable
          onPress={onEdit}
          hitSlop={4}
          accessibilityRole="button"
          accessibilityLabel="Modifica percorso"
          style={({ pressed }) => [
            styles.pillButton,
            pressed && styles.buttonPressed,
          ]}
        >
          <EditIcon size={18} color="#CBD5E1" />
          <Text style={styles.pillLabel}>Modifica</Text>
        </Pressable>

        <Pressable
          onPress={onExportPng}
          disabled={exporting}
          hitSlop={4}
          accessibilityRole="button"
          accessibilityState={{ disabled: exporting }}
          accessibilityLabel="Esporta immagine PNG"
          style={({ pressed }) => [
            styles.pillButton,
            exporting && styles.pillButtonDisabled,
            pressed && !exporting && styles.buttonPressed,
          ]}
        >
          <ImageIcon size={18} color="#CBD5E1" />
          <Text style={styles.pillLabel}>
            {exporting ? 'Esporto...' : 'Esporta PNG'}
          </Text>
        </Pressable>

        <Pressable
          onPress={onShareJson}
          disabled={exporting}
          hitSlop={4}
          accessibilityRole="button"
          accessibilityState={{ disabled: exporting }}
          accessibilityLabel="Condividi file JSON"
          style={({ pressed }) => [
            styles.pillButton,
            exporting && styles.pillButtonDisabled,
            pressed && !exporting && styles.buttonPressed,
          ]}
        >
          <ShareIcon size={18} color="#CBD5E1" />
          <Text style={styles.pillLabel}>Condividi JSON</Text>
        </Pressable>
      </ScrollView>

      <View style={styles.sectionDivider} />

      <View style={styles.setterRow}>
        <View
          style={[
            styles.setterAvatar,
            {
              backgroundColor: `${gradeColor}24`,
              borderColor: gradeColor,
            },
          ]}
        >
          {route.type === 'giro' ? (
            <RockWallIcon size={20} color={gradeColor} />
          ) : (
            <BoulderIcon size={20} color={gradeColor} />
          )}
        </View>

        <View style={styles.setterTextColumn}>
          <Text style={styles.setterLine} numberOfLines={1}>
            {trimmedSetter ? (
              <>
                {'Tracciato da '}
                <Text style={styles.setterName}>{trimmedSetter}</Text>
              </>
            ) : (
              <Text style={styles.setterName}>
                {ROUTE_TYPE_LABELS[route.type]}
              </Text>
            )}
          </Text>
          {createdDateLabel ? (
            <Text style={styles.setterDate} numberOfLines={1}>
              {createdDateLabel}
            </Text>
          ) : null}
        </View>
      </View>

      <View style={styles.notesCard}>
        <Text style={styles.notesHeader}>COMMENTI / NOTE</Text>
        {trimmedNotes ? (
          <ScrollView
            style={styles.notesScroll}
            nestedScrollEnabled
            showsVerticalScrollIndicator={false}
          >
            <Text style={styles.notesText}>{trimmedNotes}</Text>
          </ScrollView>
        ) : (
          <Text style={styles.notesPlaceholder}>
            Nessun commento — tocca Modifica per aggiungerlo
          </Text>
        )}
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  sheetContainer: {
    backgroundColor: '#181B22',
    paddingTop: 10,
  },
  grabHandle: {
    alignSelf: 'center',
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#363C4A',
    marginBottom: 12,
  },
  gradeCard: {
    marginHorizontal: 16,
    backgroundColor: '#242934',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
  },
  gradeBlock: {
    minWidth: 64,
    paddingRight: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gradeBlockPressable: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    marginRight: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(236, 28, 62, 0.55)',
    backgroundColor: 'rgba(236, 28, 62, 0.16)',
    gap: 1,
  },
  gradeActionCaption: {
    fontSize: 10,
    fontWeight: '800',
    color: '#FDA4AF',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  gradeText: {
    fontWeight: '900',
    fontStyle: 'italic',
    color: '#FFFFFF',
    letterSpacing: -0.6,
  },
  gradeDivider: {
    width: 1,
    height: 36,
    backgroundColor: '#383F4E',
    marginRight: 14,
  },
  statusBlock: {
    flex: 1,
    minWidth: 0,
    gap: 2,
    paddingRight: 10,
  },
  statusPrimary: {
    fontSize: 15,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  statusMeta: {
    fontSize: 12,
    fontWeight: '500',
    color: '#9CA3AF',
  },
  completedButton: {
    width: 50,
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  completedButtonIdle: {
    backgroundColor: '#2F3544',
    borderWidth: 1.5,
    borderColor: '#4B5563',
  },
  buttonPressed: {
    opacity: 0.78,
    transform: [{ scale: 0.96 }],
  },
  pillBar: {
    marginTop: 12,
  },
  pillBarContent: {
    paddingHorizontal: 16,
    gap: 10,
  },
  pillButton: {
    minHeight: 40,
    paddingHorizontal: 16,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#424A5C',
    backgroundColor: '#1E222B',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  pillButtonFavoriteActive: {
    borderColor: '#EC1C3E',
    backgroundColor: '#EC1C3E24',
  },
  pillButtonGradeAction: {
    borderColor: '#EC1C3E',
    backgroundColor: '#EC1C3E',
  },
  pillLabelGradeAction: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  pillButtonDisabled: {
    opacity: 0.5,
  },
  pillLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#E5E7EB',
  },
  pillLabelActive: {
    color: '#FFFFFF',
  },
  sectionDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: '#2C3240',
    marginHorizontal: 16,
    marginTop: 14,
    marginBottom: 12,
  },
  setterRow: {
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  setterAvatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  setterTextColumn: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  setterLine: {
    fontSize: 14,
    color: '#9CA3AF',
  },
  setterName: {
    fontWeight: '700',
    color: '#FFFFFF',
  },
  setterDate: {
    fontSize: 13,
    color: '#8E95A9',
  },
  notesCard: {
    marginHorizontal: 16,
    marginTop: 12,
    backgroundColor: '#20242E',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#2D3443',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  notesHeader: {
    fontSize: 11,
    fontWeight: '700',
    color: '#8E95A9',
    letterSpacing: 0.6,
    marginBottom: 4,
  },
  notesScroll: {
    maxHeight: 68,
  },
  notesText: {
    fontSize: 13,
    lineHeight: 19,
    color: '#E5E7EB',
  },
  notesPlaceholder: {
    fontSize: 12,
    fontStyle: 'italic',
    color: '#6B7280',
  },
});
