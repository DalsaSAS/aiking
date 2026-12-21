import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { isCloudConfigured } from '@/cloud/config';
import { canManageLists } from '@/cloud/permissions';
import {
  queueAndPushRouteUpsert,
  queueAndPushSetterDelete,
  queueAndPushSetterUpsert,
} from '@/cloud/sync-service';
import { StepRuleForm } from '@/components/step-rule-editor-modal';
import { WallCanvas, type CanvasTool } from '@/components/wall-canvas';
import {
  FOOT_RULE_LABELS,
  MATCH_RULE_SYMBOLS,
  ROUTE_TYPE_LABELS,
  STEP_LIMB_TAGS,
  STEP_ROLE_LABELS,
  WALL_PRIMARY_ID,
  getDefaultFootRule,
} from '@/constants';
import {
  deleteCloudSetter,
  getCloudSettings,
  getRouteWithSteps,
  getWalls,
  listCloudMembers,
  listCloudSetters,
  listHolds,
  saveCloudSetter,
  saveRouteWithSteps,
} from '@/db/repository';
import {
  CheckIcon,
  ChevronLeftIcon,
  PlusIcon,
  TrashIcon,
} from '@/screens/shared/icons';
import { HOLD_ROLE_COLORS } from '@/theme';
import type {
  CloudMember,
  CloudSetter,
  CloudSettings,
  FontGrade,
  FootRule,
  Hold,
  MatchRule,
  NormalizedPoint,
  RouteStep,
  RouteType,
  StepLimb,
  StepRole,
  Wall,
} from '@/types/climbing';
import {
  FONT_GRADES,
  getGradeRangeColor,
  isProjectGrade,
} from '@/utils/font-grades';
import { consumePendingImportedRouteDraft } from '@/utils/pending-route-draft';
import {
  formatSetterNames,
  normalizeSetterKey,
  parseSetterNames,
} from '@/utils/setters';

interface SetterOption {
  key: string;
  name: string;
  source: 'member' | 'guest' | 'legacy';
  role?: 'admin' | 'friend';
  setterId?: string;
}

interface StepDraft {
  isNew: boolean;
  id: string;
  wallId: number;
  holdId: string | null;
  freehandPath: NormalizedPoint[] | null;
  stepOrder: number;
  role: StepRole;
  topGrade?: FontGrade;
  limb: StepLimb;
  matchRule: MatchRule;
  note: string;
}

function makeTempStepId(): string {
  return `step-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function sortSteps(list: readonly RouteStep[]): RouteStep[] {
  return [...list].sort((a, b) => {
    if (a.stepOrder === 0 && b.stepOrder === 0) return 0;
    if (a.stepOrder === 0) return 1;
    if (b.stepOrder === 0) return -1;
    return a.stepOrder - b.stepOrder;
  });
}

export function RouteEditorScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const params = useLocalSearchParams<{
    id?: string;
    type?: string;
    imported?: string;
  }>();

  const routeIdParam = typeof params.id === 'string' ? params.id : undefined;
  const importedParam = params.imported === '1';
  const initialType: RouteType = params.type === 'giro' ? 'giro' : 'boulder';

  const [wall, setWall] = useState<Wall | null>(null);
  const [leftWall, setLeftWall] = useState<Wall | null>(null);
  const [secondaryWall, setSecondaryWall] = useState<Wall | null>(null);
  const [holds, setHolds] = useState<Hold[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [existingId, setExistingId] = useState<string | undefined>(routeIdParam);
  const [existingCreatedAt, setExistingCreatedAt] = useState<string | undefined>(
    undefined
  );
  const [existingOwnerDeviceId, setExistingOwnerDeviceId] = useState<
    string | undefined
  >(undefined);
  const [existingOwnerUserId, setExistingOwnerUserId] = useState<
    string | undefined
  >(undefined);
  const [localDeviceId, setLocalDeviceId] = useState<string | undefined>(
    undefined
  );
  const [localUserId, setLocalUserId] = useState<string | null>(null);

  const [routeType, setRouteType] = useState<RouteType>(initialType);
  const [name, setName] = useState('');
  const [gradeFont, setGradeFont] = useState<FontGrade>('6A');
  const [secondaryGradeFont, setSecondaryGradeFont] = useState<
    FontGrade | undefined
  >(undefined);
  const [gradeModalTarget, setGradeModalTarget] = useState<
    'primary' | 'secondary'
  >('primary');
  const [footRule, setFootRule] = useState<FootRule>(
    getDefaultFootRule(initialType)
  );
  const [footRuleTouched, setFootRuleTouched] = useState(Boolean(routeIdParam));
  const [selectedSetters, setSelectedSetters] = useState<string[]>([]);
  const [cloudSettings, setCloudSettings] = useState<CloudSettings | null>(null);
  const [cloudMembers, setCloudMembers] = useState<CloudMember[]>([]);
  const [cloudSetters, setCloudSetters] = useState<CloudSetter[]>([]);
  const [setterModalVisible, setSetterModalVisible] = useState(false);
  const [addSetterVisible, setAddSetterVisible] = useState(false);
  const [newSetterName, setNewSetterName] = useState('');
  const [setterActionBusy, setSetterActionBusy] = useState(false);
  const [notes, setNotes] = useState('');
  const [steps, setSteps] = useState<RouteStep[]>([]);

  const [tool, setTool] = useState<CanvasTool>('tap_hold');
  const [metadataExpanded, setMetadataExpanded] = useState(true);
  const [stepsExpanded, setStepsExpanded] = useState(false);
  const [gradeModalVisible, setGradeModalVisible] = useState(false);
  const [selectedHoldId, setSelectedHoldId] = useState<string | null>(null);
  const [selectedStepOrder, setSelectedStepOrder] = useState<number | null>(null);

  const [reuseHoldChoice, setReuseHoldChoice] = useState<{
    hold: Hold;
    existingSteps: RouteStep[];
  } | null>(null);
  const [draftStep, setDraftStep] = useState<StepDraft | null>(null);
  const [aiImportBanner, setAiImportBanner] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const [
          { primary, secondary, left },
          wallHolds,
          existingRoute,
          loadedCloudSettings,
          loadedMembers,
          loadedSetters,
        ] = await Promise.all([
          getWalls(),
          listHolds(),
          routeIdParam ? getRouteWithSteps(routeIdParam) : Promise.resolve(null),
          getCloudSettings(),
          listCloudMembers(),
          listCloudSetters(),
        ]);

        if (!active) {
          return;
        }

        setWall(primary);
        setLeftWall(left);
        setSecondaryWall(secondary);
        setHolds(wallHolds);
        setCloudSettings(loadedCloudSettings);
        setCloudMembers(loadedMembers);
        setCloudSetters(loadedSetters);
        setLocalDeviceId(loadedCloudSettings.deviceId);
        setLocalUserId(loadedCloudSettings.userId ?? null);

        if (existingRoute) {
          setExistingId(existingRoute.id);
          setExistingCreatedAt(existingRoute.createdAt);
          setExistingOwnerDeviceId(existingRoute.ownerDeviceId);
          setExistingOwnerUserId(existingRoute.ownerUserId);
          setRouteType(existingRoute.type);
          setName(existingRoute.name);
          setGradeFont(existingRoute.gradeFont);
          setSecondaryGradeFont(existingRoute.secondaryGradeFont);
          setFootRule(existingRoute.footRule);
          setFootRuleTouched(true);
          setSelectedSetters(parseSetterNames(existingRoute.setterName));
          setNotes(existingRoute.notes ?? '');
          setSteps(sortSteps(existingRoute.steps));
          setMetadataExpanded(false);
        } else if (importedParam) {
          const importedDraft = consumePendingImportedRouteDraft();
          if (importedDraft) {
            setRouteType(importedDraft.type);
            setFootRule(getDefaultFootRule(importedDraft.type));
            if (importedDraft.name) {
              setName(importedDraft.name);
            }
            if (importedDraft.gradeFont) {
              setGradeFont(importedDraft.gradeFont);
            }
            if (importedDraft.secondaryGradeFont) {
              setSecondaryGradeFont(importedDraft.secondaryGradeFont);
            }
            setSelectedSetters(
              parseSetterNames(
                importedDraft.setterName ?? loadedCloudSettings.defaultSetterName
              )
            );
            if (importedDraft.notes) {
              setNotes(importedDraft.notes);
            }
            setSteps(sortSteps(importedDraft.steps));
            setMetadataExpanded(!importedDraft.name);
            setAiImportBanner(
              `AI: ${importedDraft.steps.length} passaggi rilevati (${importedDraft.matchedHoldCount} prese agganciate). Controlla e premi Salva.`
            );
          } else if (loadedCloudSettings.defaultSetterName) {
            setSelectedSetters(
              parseSetterNames(loadedCloudSettings.defaultSetterName)
            );
          }
        } else if (loadedCloudSettings.defaultSetterName) {
          setSelectedSetters(
            parseSetterNames(loadedCloudSettings.defaultSetterName)
          );
        }

        if (wallHolds.length === 0) {
          setTool('lasso');
        }
      } catch (error) {
        console.error('Errore caricamento editor tracciato:', error);
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [importedParam, routeIdParam]);

  const isAdmin = useMemo(
    () =>
      canManageLists(
        cloudSettings ?? { role: 'viewer' },
        isCloudConfigured()
      ),
    [cloudSettings]
  );

  const selectedSetterKeys = useMemo(
    () => new Set(selectedSetters.map(normalizeSetterKey)),
    [selectedSetters]
  );

  const setterOptions = useMemo<SetterOption[]>(() => {
    const seen = new Set<string>();
    const options: SetterOption[] = [];

    for (const member of cloudMembers) {
      const clean = member.displayName.trim();
      if (!clean) continue;
      const key = normalizeSetterKey(clean);
      if (seen.has(key)) continue;
      seen.add(key);
      options.push({
        key,
        name: clean,
        source: 'member',
        role: member.role,
      });
    }

    const ownName = cloudSettings?.defaultSetterName?.trim() ?? '';
    if (
      ownName &&
      cloudSettings &&
      (cloudSettings.role === 'admin' || cloudSettings.role === 'friend')
    ) {
      const ownKey = normalizeSetterKey(ownName);
      if (!seen.has(ownKey)) {
        seen.add(ownKey);
        options.push({
          key: ownKey,
          name: ownName,
          source: 'member',
          role: cloudSettings.role,
        });
      }
    }

    for (const guest of cloudSetters) {
      const clean = guest.name.trim();
      if (!clean) continue;
      const key = normalizeSetterKey(clean);
      if (seen.has(key)) continue;
      seen.add(key);
      options.push({
        key,
        name: clean,
        source: 'guest',
        setterId: guest.id,
      });
    }

    for (const current of selectedSetters) {
      const clean = current.trim();
      if (!clean) continue;
      const key = normalizeSetterKey(clean);
      if (seen.has(key)) continue;
      seen.add(key);
      options.push({
        key,
        name: clean,
        source: 'legacy',
      });
    }

    return options.sort((a, b) =>
      a.name.toLowerCase().localeCompare(b.name.toLowerCase())
    );
  }, [cloudMembers, cloudSetters, cloudSettings, selectedSetters]);

  const formattedSelectedSetters = useMemo(
    () => formatSetterNames(selectedSetters),
    [selectedSetters]
  );

  const handleOpenSetterModal = useCallback(() => {
    setAddSetterVisible(false);
    setNewSetterName('');
    setSetterModalVisible(true);
    void Haptics.selectionAsync();
    void Promise.all([listCloudMembers(), listCloudSetters()])
      .then(([members, guestSetters]) => {
        setCloudMembers(members);
        setCloudSetters(guestSetters);
      })
      .catch(() => {});
  }, []);

  const handleCloseSetterModal = useCallback(() => {
    setSetterModalVisible(false);
    setAddSetterVisible(false);
    setNewSetterName('');
  }, []);

  const handleToggleSetter = useCallback((targetName: string) => {
    const key = normalizeSetterKey(targetName);
    setSelectedSetters((prev) => {
      const exists = prev.some((item) => normalizeSetterKey(item) === key);
      if (exists) {
        return prev.filter((item) => normalizeSetterKey(item) !== key);
      }
      return [...prev, targetName];
    });
    void Haptics.selectionAsync();
  }, []);

  const handleClearSetters = useCallback(() => {
    setSelectedSetters([]);
    void Haptics.selectionAsync();
  }, []);

  const handleAddGuestSetter = useCallback(async () => {
    if (setterActionBusy || !isAdmin) {
      return;
    }
    const trimmed = newSetterName.trim();
    if (!trimmed) {
      Alert.alert('Nome mancante', 'Inserisci il nome del tracciatore.');
      return;
    }
    if (trimmed.includes(',')) {
      Alert.alert(
        'Nome non valido',
        'Il nome del tracciatore non può contenere virgole.'
      );
      return;
    }

    const key = normalizeSetterKey(trimmed);
    const existingOption = setterOptions.find((opt) => opt.key === key);
    if (existingOption) {
      setSelectedSetters((prev) =>
        prev.some((item) => normalizeSetterKey(item) === key)
          ? prev
          : [...prev, existingOption.name]
      );
      setNewSetterName('');
      setAddSetterVisible(false);
      void Haptics.selectionAsync();
      return;
    }

    setSetterActionBusy(true);
    try {
      const saved = await saveCloudSetter({ name: trimmed });
      const refreshed = await listCloudSetters();
      setCloudSetters(refreshed);
      setSelectedSetters((prev) => {
        const savedKey = normalizeSetterKey(saved.name);
        if (prev.some((item) => normalizeSetterKey(item) === savedKey)) {
          return prev;
        }
        return [...prev, saved.name];
      });
      setNewSetterName('');
      setAddSetterVisible(false);
      void queueAndPushSetterUpsert(saved.id);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Impossibile aggiungere il tracciatore.';
      Alert.alert('Errore', message);
    } finally {
      setSetterActionBusy(false);
    }
  }, [isAdmin, newSetterName, setterActionBusy, setterOptions]);

  const performDeleteGuestSetter = useCallback(
    async (setterId: string, setterDisplayName: string) => {
      if (setterActionBusy || !isAdmin) {
        return;
      }
      setSetterActionBusy(true);
      try {
        await deleteCloudSetter(setterId);
        const refreshed = await listCloudSetters();
        setCloudSetters(refreshed);
        const removedKey = normalizeSetterKey(setterDisplayName);
        setSelectedSetters((prev) =>
          prev.filter((item) => normalizeSetterKey(item) !== removedKey)
        );
        void queueAndPushSetterDelete(setterId);
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : 'Impossibile eliminare il tracciatore.';
        Alert.alert('Errore', message);
      } finally {
        setSetterActionBusy(false);
      }
    },
    [isAdmin, setterActionBusy]
  );

  const handleDeleteGuestSetter = useCallback(
    (setterId: string, setterDisplayName: string) => {
      if (!isAdmin || setterActionBusy) {
        return;
      }
      const message = `Rimuovere "${setterDisplayName}" dall'elenco condiviso dei tracciatori? I tracciati già salvati manterranno il nome.`;
      if (Platform.OS === 'web') {
        if (typeof window === 'undefined' || window.confirm(message)) {
          void performDeleteGuestSetter(setterId, setterDisplayName);
        }
        return;
      }
      Alert.alert('Rimuovi tracciatore', message, [
        { text: 'Annulla', style: 'cancel' },
        {
          text: 'Rimuovi',
          style: 'destructive',
          onPress: () => {
            void performDeleteGuestSetter(setterId, setterDisplayName);
          },
        },
      ]);
    },
    [isAdmin, performDeleteGuestSetter, setterActionBusy]
  );

  const nextStepOrder = useMemo(() => {
    const numbered = steps
      .map((s) => s.stepOrder)
      .filter((order) => order > 0);
    if (numbered.length === 0) {
      return 1;
    }
    return Math.max(...numbered) + 1;
  }, [steps]);

  const handleChangeType = useCallback(
    (nextType: RouteType) => {
      setRouteType(nextType);
      if (nextType !== 'giro') {
        setSecondaryGradeFont(undefined);
      }
      if (!footRuleTouched) {
        setFootRule(getDefaultFootRule(nextType));
      }
      void Haptics.selectionAsync();
    },
    [footRuleTouched]
  );

  const openNewDraftForHold = useCallback(
    (hold: Hold) => {
      setSelectedHoldId(hold.id);
      setSelectedStepOrder(nextStepOrder);
      setDraftStep({
        isNew: true,
        id: makeTempStepId(),
        wallId: hold.wallId,
        holdId: hold.id,
        freehandPath: null,
        stepOrder: nextStepOrder,
        role: steps.length === 0 ? 'start' : 'hand',
        limb: 'any',
        matchRule: 'free',
        note: '',
      });
    },
    [nextStepOrder, steps.length]
  );

  const openEditDraftForStep = useCallback((step: RouteStep) => {
    setSelectedHoldId(step.holdId);
    setSelectedStepOrder(step.stepOrder > 0 ? step.stepOrder : null);
    setDraftStep({
      isNew: false,
      id: step.id,
      wallId: step.wallId ?? WALL_PRIMARY_ID,
      holdId: step.holdId,
      freehandPath: step.freehandPath,
      stepOrder: step.stepOrder,
      role: step.role,
      topGrade: step.topGrade,
      limb: step.limb,
      matchRule: step.matchRule,
      note: step.note ?? '',
    });
  }, []);

  const handleTapHold = useCallback(
    (hold: Hold) => {
      setSelectedHoldId(hold.id);
      if (tool === 'navigate') {
        const firstStep = steps.find((s) => s.holdId === hold.id);
        setSelectedStepOrder(firstStep?.stepOrder ?? null);
        return;
      }

      if (tool !== 'tap_hold') {
        return;
      }

      const existingOnHold = sortSteps(
        steps.filter((step) => step.holdId === hold.id)
      );
      if (existingOnHold.length === 0) {
        openNewDraftForHold(hold);
      } else {
        setReuseHoldChoice({ hold, existingSteps: existingOnHold });
      }
      void Haptics.selectionAsync();
    },
    [openNewDraftForHold, steps, tool]
  );

  const handleTapPoint = useCallback(
    (point: NormalizedPoint) => {
      if (tool === 'navigate') {
        setSelectedHoldId(null);
        setSelectedStepOrder(null);
        return;
      }

      if (tool === 'tap_hold' && holds.length === 0) {
        Alert.alert(
          'Nessuna presa mappata',
          'Usa "Disegno Libero" oppure mappa prima le prese del muro in Muro & Backup.',
          [{ text: 'OK' }]
        );
      }
      void point;
    },
    [holds.length, tool]
  );

  const handleCompleteLasso = useCallback(
    (points: NormalizedPoint[], targetWallId: number) => {
      if (points.length < 3) {
        return;
      }
      setSelectedHoldId(null);
      setSelectedStepOrder(nextStepOrder);
      setDraftStep({
        isNew: true,
        id: makeTempStepId(),
        wallId: targetWallId,
        holdId: null,
        freehandPath: points,
        stepOrder: nextStepOrder,
        role: steps.length === 0 ? 'start' : 'hand',
        limb: 'any',
        matchRule: 'free',
        note: '',
      });
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    },
    [nextStepOrder, steps.length]
  );

  const handleDraftPatch = useCallback(
    (
      patch: Partial<{
        stepOrder: number;
        role: StepRole;
        topGrade: FontGrade | undefined;
        limb: StepLimb;
        matchRule: MatchRule;
        note: string;
      }>
    ) => {
      setDraftStep((prev) => (prev ? { ...prev, ...patch } : prev));
    },
    []
  );

  const handleSaveDraft = useCallback(() => {
    if (!draftStep) {
      return;
    }

    const sanitizedOrder =
      draftStep.stepOrder > 0 ? Math.max(1, Math.round(draftStep.stepOrder)) : 0;
    const trimmedNote = draftStep.note.trim();
    const nextStep: RouteStep = {
      id: draftStep.id,
      routeId: existingId ?? 'draft',
      wallId: draftStep.wallId,
      stepOrder: sanitizedOrder,
      holdId: draftStep.holdId,
      freehandPath: draftStep.freehandPath,
      role: draftStep.role,
      ...(draftStep.role === 'finish' && draftStep.topGrade
        ? { topGrade: draftStep.topGrade }
        : {}),
      limb: draftStep.limb,
      matchRule: draftStep.matchRule,
      ...(trimmedNote.length > 0 ? { note: trimmedNote } : {}),
    };

    setSteps((prev) => {
      const filtered = prev.filter((item) => item.id !== nextStep.id);
      return sortSteps([...filtered, nextStep]);
    });
    setSelectedHoldId(nextStep.holdId);
    setSelectedStepOrder(nextStep.stepOrder);
    setDraftStep(null);
    void Haptics.selectionAsync();
  }, [draftStep, existingId]);

  const handleDeleteDraft = useCallback(() => {
    if (!draftStep) {
      return;
    }
    const targetId = draftStep.id;
    setSteps((prev) => prev.filter((item) => item.id !== targetId));
    setDraftStep(null);
    setSelectedStepOrder(null);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  }, [draftStep]);

  const handleSaveRoute = useCallback(async () => {
    if (saving) {
      return;
    }

    const trimmedName = name.trim();
    if (!trimmedName) {
      setMetadataExpanded(true);
      Alert.alert('Nome mancante', 'Inserisci un nome per questo tracciato.');
      return;
    }

    if (steps.length === 0) {
      Alert.alert(
        'Nessun passaggio',
        'Aggiungi almeno una presa o un disegno libero prima di salvare.'
      );
      return;
    }

    setSaving(true);
    try {
      const formattedSetter = formatSetterNames(selectedSetters);
      const trimmedNotes = notes.trim();
      const resolvedOwner = existingId ? existingOwnerDeviceId : localDeviceId;
      const resolvedOwnerUserId = existingId
        ? existingOwnerUserId
        : localUserId ?? undefined;
      const savedRoute = await saveRouteWithSteps(
        {
          ...(existingId ? { id: existingId } : {}),
          ...(existingCreatedAt ? { createdAt: existingCreatedAt } : {}),
          ...(resolvedOwner ? { ownerDeviceId: resolvedOwner } : {}),
          ...(resolvedOwnerUserId
            ? { ownerUserId: resolvedOwnerUserId }
            : {}),
          type: routeType,
          name: trimmedName,
          gradeFont,
          ...(routeType === 'giro' &&
          secondaryGradeFont &&
          secondaryGradeFont !== gradeFont
            ? { secondaryGradeFont }
            : {}),
          footRule,
          ...(formattedSetter.length > 0 ? { setterName: formattedSetter } : {}),
          ...(trimmedNotes.length > 0 ? { notes: trimmedNotes } : {}),
        },
        steps.map((step) => ({
          id: step.id,
          wallId: step.wallId ?? WALL_PRIMARY_ID,
          stepOrder: step.stepOrder,
          holdId: step.holdId,
          freehandPath: step.freehandPath,
          role: step.role,
          ...(step.role === 'finish' && step.topGrade
            ? { topGrade: step.topGrade }
            : {}),
          limb: step.limb,
          matchRule: step.matchRule,
          ...(step.note !== undefined ? { note: step.note } : {}),
        }))
      );
      void queueAndPushRouteUpsert(savedRoute.id);
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.back();
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Impossibile salvare il tracciato.';
      Alert.alert('Errore salvataggio', message);
    } finally {
      setSaving(false);
    }
  }, [
    existingCreatedAt,
    existingId,
    existingOwnerDeviceId,
    existingOwnerUserId,
    footRule,
    gradeFont,
    localDeviceId,
    localUserId,
    name,
    notes,
    routeType,
    router,
    saving,
    secondaryGradeFont,
    selectedSetters,
    steps,
  ]);

  const handleCancel = useCallback(() => {
    if (steps.length > 0 || name.trim().length > 0) {
      Alert.alert(
        'Annulla modifiche',
        'Le modifiche non salvate andranno perse. Vuoi uscire?',
        [
          { text: 'Continua a modificare', style: 'cancel' },
          { text: 'Esci', style: 'destructive', onPress: () => router.back() },
        ]
      );
      return;
    }
    router.back();
  }, [name, router, steps.length]);

  const titleText = existingId
    ? 'Modifica Tracciato'
    : routeType === 'giro'
      ? 'Nuovo Giro'
      : 'Nuovo Boulder';

  const gradeColor = getGradeRangeColor(gradeFont, secondaryGradeFont);

  return (
    <View style={[styles.container, { backgroundColor: '#181B22' }]}>
      <StatusBar barStyle="light-content" />

      <View
        style={[
          styles.topBar,
          {
            backgroundColor: gradeColor,
            paddingTop: insets.top,
          },
        ]}
      >
        <View style={styles.topBarInner}>
          <Pressable
            onPress={handleCancel}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Annulla"
            style={({ pressed }) => [
              styles.headerAction,
              pressed && styles.pressed,
            ]}
          >
            <ChevronLeftIcon size={22} color="#FFFFFF" />
            <Text style={styles.cancelText}>Annulla</Text>
          </Pressable>

          <Text numberOfLines={1} style={styles.headerTitle}>
            {titleText}
          </Text>

          <Pressable
            disabled={saving || loading}
            onPress={() => {
              void handleSaveRoute();
            }}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Salva tracciato"
            style={({ pressed }) => [
              styles.savePill,
              (saving || loading) && styles.savePillDisabled,
              pressed && !saving && !loading && styles.pressed,
            ]}
          >
            <Text style={styles.savePillText}>
              {saving ? 'Salvo...' : 'Salva'}
            </Text>
          </Pressable>
        </View>
      </View>

      {loading ? (
        <View style={styles.centerState}>
          <ActivityIndicator size="large" color={gradeColor} />
        </View>
      ) : !wall || !wall.imageUri ? (
        <View style={styles.centerState}>
          <Text style={styles.emptyText}>
            Carica prima una foto del muro in Muro & Backup.
          </Text>
          <Pressable
            onPress={() => router.back()}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Torna indietro"
            style={({ pressed }) => [
              styles.emptyBackPill,
              { backgroundColor: gradeColor },
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.savePillText}>Indietro</Text>
          </Pressable>
        </View>
      ) : (
        <>
          <View style={styles.metaCard}>
            <View style={styles.metaTopRow}>
              <TextInput
                value={name}
                onChangeText={setName}
                placeholder="Nome tracciato (es. Strapiombo 1)"
                placeholderTextColor="#8E95A9"
                style={styles.nameInput}
              />

              <Pressable
                onPress={() => {
                  setGradeModalTarget('primary');
                  setGradeModalVisible(true);
                }}
                hitSlop={4}
                accessibilityRole="button"
                accessibilityLabel={
                  isProjectGrade(gradeFont)
                    ? 'Progetto (?), tocca per cambiare grado'
                    : `Grado ${gradeFont}, tocca per cambiare`
                }
                style={({ pressed }) => [
                  styles.gradeSelector,
                  { backgroundColor: gradeColor },
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.gradeSelectorText}>{gradeFont} ▾</Text>
              </Pressable>

              {routeType === 'giro' ? (
                <Pressable
                  onPress={() => {
                    setGradeModalTarget('secondary');
                    setGradeModalVisible(true);
                  }}
                  hitSlop={4}
                  accessibilityRole="button"
                  accessibilityLabel={
                    secondaryGradeFont
                      ? isProjectGrade(secondaryGradeFont)
                        ? 'Secondo grado progetto (?), tocca per cambiare'
                        : `Secondo grado ${secondaryGradeFont}, tocca per cambiare`
                      : 'Aggiungi secondo grado'
                  }
                  style={({ pressed }) => [
                    styles.gradeSelector,
                    secondaryGradeFont
                      ? {
                          backgroundColor:
                            getGradeRangeColor(secondaryGradeFont),
                        }
                      : styles.secondaryGradeEmpty,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text
                    style={[
                      secondaryGradeFont
                        ? styles.gradeSelectorText
                        : styles.secondaryGradeEmptyText,
                    ]}
                  >
                    {secondaryGradeFont ? `${secondaryGradeFont} ▾` : '+2°'}
                  </Text>
                </Pressable>
              ) : null}

              <Pressable
                onPress={() => setMetadataExpanded((prev) => !prev)}
                hitSlop={4}
                accessibilityRole="button"
                accessibilityLabel={
                  metadataExpanded
                    ? 'Nascondi dettagli tracciato'
                    : 'Mostra dettagli tracciato'
                }
                style={({ pressed }) => [
                  styles.collapseButton,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.collapseButtonText}>
                  {metadataExpanded ? '▲' : '▼'}
                </Text>
              </Pressable>
            </View>

            {metadataExpanded ? (
              <View style={styles.metaDetails}>
                <View style={styles.metaRow}>
                  <Text style={styles.metaLabel}>Tipo</Text>
                  <View style={styles.pillRow}>
                    {(['boulder', 'giro'] as const).map((t) => {
                      const active = routeType === t;
                      return (
                        <Pressable
                          key={t}
                          onPress={() => handleChangeType(t)}
                          hitSlop={4}
                          accessibilityRole="button"
                          accessibilityState={{ selected: active }}
                          style={({ pressed }) => [
                            styles.smallChip,
                            active
                              ? {
                                  backgroundColor: gradeColor,
                                  borderColor: gradeColor,
                                }
                              : styles.smallChipIdle,
                            pressed && styles.pressed,
                          ]}
                        >
                          <Text
                            style={[
                              styles.smallChipText,
                              active
                                ? styles.smallChipTextActive
                                : styles.smallChipTextIdle,
                            ]}
                          >
                            {ROUTE_TYPE_LABELS[t]}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                <View style={styles.metaRow}>
                  <Text style={styles.metaLabel}>Piedi</Text>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.pillRow}
                  >
                    {(['obligated', 'free', 'marked_only'] as const).map((rule) => {
                      const active = footRule === rule;
                      return (
                        <Pressable
                          key={rule}
                          onPress={() => {
                            setFootRule(rule);
                            setFootRuleTouched(true);
                            void Haptics.selectionAsync();
                          }}
                          hitSlop={4}
                          accessibilityRole="button"
                          accessibilityState={{ selected: active }}
                          style={({ pressed }) => [
                            styles.smallChip,
                            active
                              ? {
                                  backgroundColor: gradeColor,
                                  borderColor: gradeColor,
                                }
                              : styles.smallChipIdle,
                            pressed && styles.pressed,
                          ]}
                        >
                          <Text
                            style={[
                              styles.smallChipText,
                              active
                                ? styles.smallChipTextActive
                                : styles.smallChipTextIdle,
                            ]}
                          >
                            {FOOT_RULE_LABELS[rule]}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                </View>

                <Pressable
                  onPress={handleOpenSetterModal}
                  accessibilityRole="button"
                  accessibilityLabel={
                    formattedSelectedSetters
                      ? `Tracciatori selezionati: ${formattedSelectedSetters}`
                      : 'Seleziona tracciatori'
                  }
                  style={({ pressed }) => [
                    styles.setterPickerRow,
                    pressed && styles.pressed,
                  ]}
                >
                  <View style={styles.setterPickerTextWrap}>
                    {formattedSelectedSetters ? (
                      <Text numberOfLines={1} style={styles.setterPickerValue}>
                        <Text style={styles.setterPickerPrefix}>
                          Tracciatori:{' '}
                        </Text>
                        {formattedSelectedSetters}
                      </Text>
                    ) : (
                      <Text
                        numberOfLines={1}
                        style={styles.setterPickerPlaceholder}
                      >
                        Seleziona tracciatori (opzionale)
                      </Text>
                    )}
                  </View>
                  <View style={styles.setterPickerRight}>
                    {selectedSetters.length > 1 ? (
                      <View
                        style={[
                          styles.setterCountPill,
                          { backgroundColor: gradeColor },
                        ]}
                      >
                        <Text style={styles.setterCountPillText}>
                          {selectedSetters.length}
                        </Text>
                      </View>
                    ) : null}
                    <Text style={styles.setterPickerChevron}>▾</Text>
                  </View>
                </Pressable>

                <View style={styles.commentsField}>
                  <Text style={styles.commentsLabel}>Commenti / Note</Text>
                  <TextInput
                    value={notes}
                    onChangeText={setNotes}
                    placeholder="Commenti / Note (opzionale, es. partenza seduto, beta...)"
                    placeholderTextColor="#8E95A9"
                    multiline
                    numberOfLines={3}
                    textAlignVertical="top"
                    maxLength={500}
                    style={styles.commentsTextarea}
                  />
                </View>
              </View>
            ) : null}
          </View>

          {aiImportBanner ? (
            <View style={styles.aiBanner}>
              <Text style={styles.aiBannerText} numberOfLines={2}>
                {aiImportBanner}
              </Text>
              <Pressable
                onPress={() => setAiImportBanner(null)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Chiudi avviso AI"
              >
                <Text style={styles.aiBannerClose}>✕</Text>
              </Pressable>
            </View>
          ) : null}

          <View style={styles.canvasWrapper}>
            <WallCanvas
              wall={wall}
              leftWall={leftWall}
              secondaryWall={secondaryWall}
              holds={holds}
              steps={steps}
              mode="edit_route"
              tool={tool}
              selectedHoldId={selectedHoldId}
              selectedStepOrder={selectedStepOrder}
              onTapPoint={(pt) => handleTapPoint(pt)}
              onTapHold={handleTapHold}
              onCompleteLasso={handleCompleteLasso}
            />
          </View>

          <View
            style={[
              styles.bottomPanel,
              { paddingBottom: Math.max(12, insets.bottom + 4) },
            ]}
          >
            <View style={styles.toolSwitchRow}>
              {(
                [
                  { id: 'navigate', label: 'Naviga' },
                  { id: 'tap_hold', label: 'Tocca Presa' },
                  { id: 'lasso', label: 'Disegno Libero' },
                ] as const
              ).map((item) => {
                const active = tool === item.id;
                return (
                  <Pressable
                    key={item.id}
                    onPress={() => {
                      setTool(item.id);
                      void Haptics.selectionAsync();
                    }}
                    hitSlop={4}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    style={({ pressed }) => [
                      styles.toolButton,
                      active
                        ? {
                            backgroundColor: gradeColor,
                            borderColor: gradeColor,
                          }
                        : styles.toolButtonIdle,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.toolButtonText,
                        active
                          ? styles.toolButtonTextActive
                          : styles.toolButtonTextIdle,
                      ]}
                    >
                      {item.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <View style={styles.stepsHeaderRow}>
              <Text style={styles.stepsTitle}>
                Sequenza passaggi ({steps.length})
              </Text>
              {steps.length > 0 ? (
                <Pressable
                  onPress={() => setStepsExpanded((prev) => !prev)}
                  hitSlop={10}
                  accessibilityRole="button"
                >
                  <Text style={[styles.stepsToggle, { color: gradeColor }]}>
                    {stepsExpanded ? 'Riduci' : 'Espandi'}
                  </Text>
                </Pressable>
              ) : null}
            </View>

            {steps.length === 0 ? (
              <Text style={styles.noStepsText}>
                {holds.length > 0
                  ? 'Tocca una presa mappata o disegna a mano libera per aggiungere il passo #1.'
                  : 'Usa Disegno Libero per tracciare il primo passaggio sulla foto.'}
              </Text>
            ) : (
              <ScrollView
                style={stepsExpanded ? styles.stepsListExpanded : styles.stepsListCompact}
                contentContainerStyle={styles.stepsListContent}
              >
                {steps.map((step) => {
                  const roleColor = HOLD_ROLE_COLORS[step.role];
                  const roleBadgeTextColor =
                    step.role === 'finish' || step.role === 'foot_only'
                      ? '#FFFFFF'
                      : '#0B0F17';
                  const limbTag = STEP_LIMB_TAGS[step.limb];
                  const matchSymbol = MATCH_RULE_SYMBOLS[step.matchRule];
                  const isSelected =
                    step.stepOrder > 0 && selectedStepOrder === step.stepOrder;

                  return (
                    <Pressable
                      key={step.id}
                      onPress={() => openEditDraftForStep(step)}
                      style={({ pressed }) => [
                        styles.stepRow,
                        {
                          borderColor: isSelected ? gradeColor : '#363E50',
                        },
                        pressed && styles.pressed,
                      ]}
                    >
                      <View
                        style={[
                          styles.stepOrderBadge,
                          { backgroundColor: roleColor },
                        ]}
                      >
                        <Text
                          style={[
                            styles.stepOrderText,
                            { color: roleBadgeTextColor },
                          ]}
                        >
                          {step.role === 'finish' && step.topGrade
                            ? step.topGrade
                            : step.stepOrder > 0
                              ? step.stepOrder
                              : '•'}
                        </Text>
                      </View>

                      <View style={styles.stepInfo}>
                        <Text
                          numberOfLines={1}
                          style={styles.stepPrimaryText}
                        >
                          {STEP_ROLE_LABELS[step.role]}
                          {limbTag ? ` · ${limbTag}` : ''}
                          {matchSymbol ? ` · ${matchSymbol}` : ''}
                          {step.freehandPath ? ' · Disegno libero' : ''}
                        </Text>
                        {step.note ? (
                          <Text
                            numberOfLines={1}
                            style={styles.stepNoteText}
                          >
                            {step.note}
                          </Text>
                        ) : null}
                      </View>

                      <Text style={[styles.editLinkText, { color: gradeColor }]}>
                        Modifica
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}
          </View>
        </>
      )}

      <Modal
        visible={gradeModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setGradeModalVisible(false)}
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => setGradeModalVisible(false)}
        >
          <Pressable style={styles.gradeModalCard} onPress={() => {}}>
            <Text style={styles.modalTitle}>
              {gradeModalTarget === 'secondary'
                ? 'Seleziona 2° Grado Font'
                : 'Seleziona Grado Font'}
            </Text>
            {gradeModalTarget === 'secondary' && secondaryGradeFont ? (
              <Pressable
                onPress={() => {
                  setSecondaryGradeFont(undefined);
                  setGradeModalVisible(false);
                  void Haptics.selectionAsync();
                }}
                style={({ pressed }) => [
                  styles.removeGradeButton,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.removeGradeText}>Rimuovi 2° grado</Text>
              </Pressable>
            ) : null}
            <View style={styles.gradeGrid}>
              {FONT_GRADES.map((grade) => {
                const active =
                  gradeModalTarget === 'secondary'
                    ? secondaryGradeFont === grade
                    : gradeFont === grade;
                const itemColor = getGradeRangeColor(grade);
                const isProject = isProjectGrade(grade);
                return (
                  <Pressable
                    key={grade}
                    onPress={() => {
                      if (gradeModalTarget === 'secondary') {
                        setSecondaryGradeFont(
                          grade === gradeFont ? undefined : grade
                        );
                      } else {
                        setGradeFont(grade);
                        if (secondaryGradeFont === grade) {
                          setSecondaryGradeFont(undefined);
                        }
                      }
                      setGradeModalVisible(false);
                      void Haptics.selectionAsync();
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={
                      isProject ? 'Progetto (?)' : `Grado ${grade}`
                    }
                    accessibilityState={{ selected: active }}
                    style={({ pressed }) => [
                      styles.gradeGridItem,
                      active
                        ? {
                            backgroundColor: itemColor,
                            borderColor: itemColor,
                          }
                        : {
                            backgroundColor: '#242934',
                            borderColor: `${itemColor}66`,
                          },
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text
                      style={[
                        styles.gradeGridText,
                        isProject && styles.gradeGridProjectSymbol,
                        active
                          ? styles.gradeGridTextActive
                          : styles.gradeGridTextIdle,
                      ]}
                    >
                      {grade}
                    </Text>
                    {isProject ? (
                      <Text
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        style={[
                          styles.gradeGridProjectCaption,
                          active
                            ? styles.gradeGridProjectCaptionActive
                            : styles.gradeGridProjectCaptionIdle,
                        ]}
                      >
                        Progetto
                      </Text>
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal
        visible={reuseHoldChoice !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setReuseHoldChoice(null)}
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => setReuseHoldChoice(null)}
        >
          <Pressable style={styles.choiceModalCard} onPress={() => {}}>
            <Text style={styles.modalTitle}>Presa già assegnata</Text>
            <Text style={styles.modalSubtitle}>
              Puoi aggiungere un nuovo passaggio su questa presa oppure modificarne uno esistente.
            </Text>

            <Pressable
              onPress={() => {
                const hold = reuseHoldChoice?.hold;
                setReuseHoldChoice(null);
                if (hold) {
                  openNewDraftForHold(hold);
                }
              }}
              style={({ pressed }) => [
                styles.choicePrimaryButton,
                { backgroundColor: gradeColor },
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.choicePrimaryButtonText}>
                + Aggiungi passaggio (#{nextStepOrder})
              </Text>
            </Pressable>

            {reuseHoldChoice?.existingSteps.map((step) => (
              <Pressable
                key={step.id}
                onPress={() => {
                  setReuseHoldChoice(null);
                  openEditDraftForStep(step);
                }}
                style={({ pressed }) => [
                  styles.choiceSecondaryButton,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.choiceSecondaryText}>
                  {step.stepOrder > 0
                    ? `Modifica passaggio #${step.stepOrder} (${STEP_ROLE_LABELS[step.role]})`
                    : `Modifica passaggio senza numero (${STEP_ROLE_LABELS[step.role]})`}
                </Text>
              </Pressable>
            ))}

            <Pressable
              onPress={() => setReuseHoldChoice(null)}
              style={({ pressed }) => [
                styles.choiceCancelButton,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.choiceCancelText}>Annulla</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal
        visible={setterModalVisible}
        transparent
        animationType="fade"
        onRequestClose={handleCloseSetterModal}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalBackdrop}
        >
          <Pressable
            style={styles.setterModalBackdropPress}
            onPress={handleCloseSetterModal}
          >
            <Pressable style={styles.setterModalCard} onPress={() => {}}>
              <View style={styles.setterModalHeader}>
                <Text style={styles.setterModalTitle}>
                  Seleziona Tracciatori
                </Text>
                {selectedSetters.length > 0 ? (
                  <Pressable
                    onPress={handleClearSetters}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel="Azzera tracciatori selezionati"
                    style={({ pressed }) => [pressed && styles.pressed]}
                  >
                    <Text style={styles.setterClearText}>Azzera</Text>
                  </Pressable>
                ) : null}
              </View>

              <Text style={styles.setterModalSubtitle}>
                Puoi selezionare uno o più tracciatori per questo tracciato.
              </Text>

              {setterOptions.length === 0 ? (
                <View style={styles.setterEmptyBox}>
                  <Text style={styles.setterEmptyText}>
                    Nessun tracciatore disponibile.
                  </Text>
                  <Text style={styles.setterEmptySubtext}>
                    {isAdmin
                      ? 'Usa il tasto qui sotto per aggiungere tracciatori condivisi.'
                      : 'Accedi dalla schermata Home per comparire in elenco.'}
                  </Text>
                </View>
              ) : (
                <ScrollView
                  style={styles.setterListScroll}
                  contentContainerStyle={styles.setterListContent}
                  keyboardShouldPersistTaps="handled"
                >
                  {setterOptions.map((option) => {
                    const isSelected = selectedSetterKeys.has(option.key);
                    return (
                      <View
                        key={option.key}
                        style={[
                          styles.setterOptionRow,
                          isSelected && { borderColor: gradeColor },
                        ]}
                      >
                        <Pressable
                          onPress={() => handleToggleSetter(option.name)}
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked: isSelected }}
                          accessibilityLabel={option.name}
                          style={({ pressed }) => [
                            styles.setterOptionMain,
                            pressed && styles.pressed,
                          ]}
                        >
                          <View
                            style={[
                              styles.setterCheckBox,
                              isSelected
                                ? {
                                    backgroundColor: gradeColor,
                                    borderColor: gradeColor,
                                  }
                                : styles.setterCheckBoxIdle,
                            ]}
                          >
                            {isSelected ? (
                              <CheckIcon size={13} color="#FFFFFF" />
                            ) : null}
                          </View>
                          <Text
                            numberOfLines={1}
                            style={styles.setterOptionName}
                          >
                            {option.name}
                          </Text>
                          {option.source === 'member' &&
                          option.role === 'admin' ? (
                            <View style={styles.setterRoleBadge}>
                              <Text style={styles.setterRoleBadgeText}>
                                Admin
                              </Text>
                            </View>
                          ) : option.source === 'guest' ? (
                            <View style={styles.setterGuestBadge}>
                              <Text style={styles.setterGuestBadgeText}>
                                Ospite
                              </Text>
                            </View>
                          ) : option.source === 'legacy' ? (
                            <View style={styles.setterGuestBadge}>
                              <Text style={styles.setterGuestBadgeText}>
                                Esistente
                              </Text>
                            </View>
                          ) : null}
                        </Pressable>

                        {isAdmin &&
                        option.source === 'guest' &&
                        option.setterId ? (
                          <Pressable
                            disabled={setterActionBusy}
                            onPress={() =>
                              handleDeleteGuestSetter(
                                option.setterId!,
                                option.name
                              )
                            }
                            hitSlop={6}
                            accessibilityRole="button"
                            accessibilityLabel={`Rimuovi tracciatore ${option.name}`}
                            style={({ pressed }) => [
                              styles.setterDeleteButton,
                              pressed && styles.pressed,
                            ]}
                          >
                            <TrashIcon size={16} color="#EF4444" />
                          </Pressable>
                        ) : null}
                      </View>
                    );
                  })}
                </ScrollView>
              )}

              {isAdmin ? (
                addSetterVisible ? (
                  <View style={styles.addSetterCard}>
                    <Text style={styles.addSetterLabel}>
                      Nuovo tracciatore (condiviso con tutti)
                    </Text>
                    <TextInput
                      value={newSetterName}
                      onChangeText={setNewSetterName}
                      placeholder="Nome tracciatore (es. Marco)"
                      placeholderTextColor="#8E95A9"
                      maxLength={40}
                      autoFocus
                      returnKeyType="done"
                      onSubmitEditing={() => {
                        void handleAddGuestSetter();
                      }}
                      style={styles.addSetterInput}
                    />
                    <View style={styles.addSetterActions}>
                      <Pressable
                        onPress={() => {
                          setAddSetterVisible(false);
                          setNewSetterName('');
                        }}
                        style={({ pressed }) => [
                          styles.addSetterCancelButton,
                          pressed && styles.pressed,
                        ]}
                      >
                        <Text style={styles.addSetterCancelText}>Annulla</Text>
                      </Pressable>
                      <Pressable
                        disabled={setterActionBusy || !newSetterName.trim()}
                        onPress={() => {
                          void handleAddGuestSetter();
                        }}
                        style={({ pressed }) => [
                          styles.addSetterSaveButton,
                          { backgroundColor: gradeColor },
                          (setterActionBusy || !newSetterName.trim()) &&
                            styles.savePillDisabled,
                          pressed && styles.pressed,
                        ]}
                      >
                        <Text style={styles.addSetterSaveText}>
                          {setterActionBusy ? 'Salvo...' : 'Aggiungi'}
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                ) : (
                  <Pressable
                    onPress={() => {
                      setAddSetterVisible(true);
                      void Haptics.selectionAsync();
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="Aggiungi tracciatore non loggato"
                    style={({ pressed }) => [
                      styles.addSetterTrigger,
                      pressed && styles.pressed,
                    ]}
                  >
                    <PlusIcon size={16} color="#FFFFFF" />
                    <Text style={styles.addSetterTriggerText}>
                      Aggiungi tracciatore
                    </Text>
                  </Pressable>
                )
              ) : null}

              <Pressable
                onPress={handleCloseSetterModal}
                accessibilityRole="button"
                accessibilityLabel="Conferma tracciatori"
                style={({ pressed }) => [
                  styles.choicePrimaryButton,
                  { backgroundColor: gradeColor },
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.choicePrimaryButtonText}>
                  {selectedSetters.length > 0
                    ? `Conferma (${selectedSetters.length})`
                    : 'Conferma'}
                </Text>
              </Pressable>
            </Pressable>
          </Pressable>
        </KeyboardAvoidingView>
      </Modal>

      <Modal
        visible={draftStep !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setDraftStep(null)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalBackdrop}
        >
          <ScrollView
            contentContainerStyle={styles.stepModalScroll}
            keyboardShouldPersistTaps="handled"
          >
            {draftStep ? (
              <View style={styles.stepFormCard}>
                <StepRuleForm
                  stepOrder={draftStep.stepOrder}
                  suggestedOrder={nextStepOrder}
                  role={draftStep.role}
                  topGrade={draftStep.topGrade}
                  suggestedTopGrades={
                    secondaryGradeFont && secondaryGradeFont !== gradeFont
                      ? [gradeFont, secondaryGradeFont]
                      : [gradeFont]
                  }
                  limb={draftStep.limb}
                  matchRule={draftStep.matchRule}
                  note={draftStep.note}
                  onChange={handleDraftPatch}
                  onSave={handleSaveDraft}
                  onDelete={draftStep.isNew ? undefined : handleDeleteDraft}
                  onCancel={() => setDraftStep(null)}
                />
              </View>
            ) : null}
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  topBar: {
    width: '100%',
  },
  topBarInner: {
    height: 52,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  headerAction: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingRight: 4,
  },
  cancelText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  headerTitle: {
    flex: 1,
    textAlign: 'center',
    fontSize: 17,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  savePill: {
    minHeight: 36,
    paddingHorizontal: 16,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.22)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  aiBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#241B3A',
    borderBottomColor: '#4C3680',
    borderBottomWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  aiBannerText: {
    flex: 1,
    color: '#EDE9FE',
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 16,
  },
  aiBannerClose: {
    color: '#C4B5FD',
    fontSize: 14,
    fontWeight: '700',
    paddingHorizontal: 4,
  },
  savePillDisabled: {
    opacity: 0.5,
  },
  savePillText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  emptyBackPill: {
    minHeight: 44,
    paddingHorizontal: 22,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 14,
    backgroundColor: '#181B22',
  },
  emptyText: {
    color: '#F1F5F9',
    fontSize: 15,
    fontWeight: '600',
    textAlign: 'center',
  },
  metaCard: {
    backgroundColor: '#181B22',
    borderBottomWidth: 1,
    borderBottomColor: '#2A303D',
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
  },
  metaTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  nameInput: {
    flex: 1,
    minHeight: 42,
    backgroundColor: '#242934',
    borderWidth: 1,
    borderColor: '#363E50',
    borderRadius: 12,
    paddingHorizontal: 12,
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
  },
  gradeSelector: {
    minHeight: 42,
    paddingHorizontal: 12,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gradeSelectorText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '900',
    fontStyle: 'italic',
    letterSpacing: -0.3,
  },
  secondaryGradeEmpty: {
    backgroundColor: '#242934',
    borderWidth: 1,
    borderColor: '#363E50',
  },
  secondaryGradeEmptyText: {
    color: '#CBD5E1',
    fontSize: 14,
    fontWeight: '700',
  },
  collapseButton: {
    minWidth: 40,
    minHeight: 40,
    borderRadius: 12,
    backgroundColor: '#242934',
    borderWidth: 1,
    borderColor: '#363E50',
    alignItems: 'center',
    justifyContent: 'center',
  },
  collapseButtonText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  metaDetails: {
    gap: 8,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  metaLabel: {
    color: '#8E95A9',
    fontSize: 12,
    fontWeight: '700',
    width: 38,
  },
  pillRow: {
    flexDirection: 'row',
    gap: 6,
  },
  smallChip: {
    minHeight: 36,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  smallChipIdle: {
    backgroundColor: '#242934',
    borderColor: '#363E50',
  },
  smallChipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  smallChipTextActive: {
    color: '#FFFFFF',
  },
  smallChipTextIdle: {
    color: '#CBD5E1',
  },
  setterPickerRow: {
    minHeight: 42,
    backgroundColor: '#242934',
    borderWidth: 1,
    borderColor: '#363E50',
    borderRadius: 12,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  setterPickerTextWrap: {
    flex: 1,
  },
  setterPickerPrefix: {
    color: '#8E95A9',
    fontWeight: '600',
  },
  setterPickerValue: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  setterPickerPlaceholder: {
    color: '#8E95A9',
    fontSize: 13,
  },
  setterPickerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  setterCountPill: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  setterCountPillText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
  setterPickerChevron: {
    color: '#8E95A9',
    fontSize: 13,
    fontWeight: '700',
  },
  setterModalBackdropPress: {
    flex: 1,
    justifyContent: 'center',
  },
  setterModalCard: {
    backgroundColor: '#181B22',
    borderColor: '#2E3545',
    borderRadius: 20,
    borderWidth: 1,
    padding: 18,
    gap: 12,
    maxHeight: '85%',
  },
  setterModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  setterModalTitle: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '800',
  },
  setterClearText: {
    color: '#EF4444',
    fontSize: 13,
    fontWeight: '700',
  },
  setterModalSubtitle: {
    color: '#8E95A9',
    fontSize: 13,
    lineHeight: 18,
  },
  setterEmptyBox: {
    backgroundColor: '#242934',
    borderColor: '#363E50',
    borderWidth: 1,
    borderRadius: 12,
    padding: 16,
    alignItems: 'center',
    gap: 4,
  },
  setterEmptyText: {
    color: '#E2E8F0',
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'center',
  },
  setterEmptySubtext: {
    color: '#8E95A9',
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 17,
  },
  setterListScroll: {
    maxHeight: 260,
  },
  setterListContent: {
    gap: 8,
  },
  setterOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#242934',
    borderColor: '#363E50',
    borderWidth: 1,
    borderRadius: 12,
    minHeight: 46,
    paddingLeft: 12,
    paddingRight: 8,
    gap: 8,
  },
  setterOptionMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
  },
  setterCheckBox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  setterCheckBoxIdle: {
    backgroundColor: '#181B22',
    borderColor: '#4B5563',
  },
  setterOptionName: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
  },
  setterRoleBadge: {
    backgroundColor: 'rgba(236,28,62,0.18)',
    borderColor: 'rgba(236,28,62,0.45)',
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  setterRoleBadgeText: {
    color: '#FDA4AF',
    fontSize: 10,
    fontWeight: '800',
  },
  setterGuestBadge: {
    backgroundColor: '#181B22',
    borderColor: '#363E50',
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  setterGuestBadgeText: {
    color: '#94A3B8',
    fontSize: 10,
    fontWeight: '700',
  },
  setterDeleteButton: {
    width: 34,
    height: 34,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addSetterTrigger: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#4B5563',
    backgroundColor: '#242934',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 14,
  },
  addSetterTriggerText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  addSetterCard: {
    backgroundColor: '#242934',
    borderColor: '#363E50',
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 10,
  },
  addSetterLabel: {
    color: '#CBD5E1',
    fontSize: 12,
    fontWeight: '700',
  },
  addSetterInput: {
    minHeight: 40,
    backgroundColor: '#181B22',
    borderColor: '#363E50',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    color: '#FFFFFF',
    fontSize: 14,
  },
  addSetterActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
  },
  addSetterCancelButton: {
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addSetterCancelText: {
    color: '#9CA3AF',
    fontSize: 13,
    fontWeight: '600',
  },
  addSetterSaveButton: {
    minHeight: 36,
    paddingHorizontal: 16,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addSetterSaveText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
  },
  commentsField: {
    gap: 5,
  },
  commentsLabel: {
    color: '#8E95A9',
    fontSize: 12,
    fontWeight: '700',
  },
  commentsTextarea: {
    minHeight: 74,
    backgroundColor: '#242934',
    borderWidth: 1,
    borderColor: '#363E50',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: '#FFFFFF',
    fontSize: 13,
    lineHeight: 19,
  },
  canvasWrapper: {
    flex: 1,
    backgroundColor: '#000000',
  },
  bottomPanel: {
    backgroundColor: '#181B22',
    borderTopWidth: 1,
    borderTopColor: '#2A303D',
    paddingHorizontal: 12,
    paddingTop: 10,
    gap: 8,
  },
  toolSwitchRow: {
    flexDirection: 'row',
    gap: 8,
  },
  toolButton: {
    flex: 1,
    minHeight: 40,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  toolButtonIdle: {
    backgroundColor: '#242934',
    borderColor: '#384052',
  },
  toolButtonText: {
    fontSize: 13,
    fontWeight: '700',
  },
  toolButtonTextActive: {
    color: '#FFFFFF',
  },
  toolButtonTextIdle: {
    color: '#CBD5E1',
  },
  stepsHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  stepsTitle: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  stepsToggle: {
    fontSize: 13,
    fontWeight: '700',
  },
  noStepsText: {
    color: '#8E95A9',
    fontSize: 12,
    lineHeight: 17,
    paddingBottom: 2,
  },
  stepsListCompact: {
    maxHeight: 112,
  },
  stepsListExpanded: {
    maxHeight: 220,
  },
  stepsListContent: {
    gap: 6,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#242934',
    borderWidth: 1,
    borderRadius: 12,
    minHeight: 46,
    paddingHorizontal: 10,
    paddingVertical: 7,
    gap: 10,
  },
  stepOrderBadge: {
    minWidth: 28,
    height: 28,
    borderRadius: 14,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepOrderText: {
    fontSize: 12,
    fontWeight: '800',
  },
  stepInfo: {
    flex: 1,
    gap: 2,
  },
  stepPrimaryText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  stepNoteText: {
    color: '#8E95A9',
    fontSize: 11,
  },
  editLinkText: {
    fontSize: 12,
    fontWeight: '700',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.72)',
    justifyContent: 'center',
    padding: 20,
  },
  gradeModalCard: {
    backgroundColor: '#181B22',
    borderColor: '#2E3545',
    borderRadius: 20,
    borderWidth: 1,
    padding: 18,
    gap: 14,
  },
  modalTitle: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '800',
    textAlign: 'center',
  },
  modalSubtitle: {
    color: '#8E95A9',
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center',
  },
  removeGradeButton: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    backgroundColor: '#242934',
    borderColor: '#EF4444',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  removeGradeText: {
    color: '#EF4444',
    fontSize: 14,
    fontWeight: '700',
  },
  gradeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    justifyContent: 'center',
  },
  gradeGridItem: {
    width: 58,
    height: 44,
    borderRadius: 12,
    borderWidth: 1.5,
    paddingHorizontal: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gradeGridText: {
    fontSize: 14,
    fontWeight: '800',
  },
  gradeGridProjectSymbol: {
    fontSize: 15,
    lineHeight: 17,
  },
  gradeGridProjectCaption: {
    fontSize: 9,
    fontWeight: '700',
    lineHeight: 11,
  },
  gradeGridProjectCaptionActive: {
    color: 'rgba(255, 255, 255, 0.92)',
  },
  gradeGridProjectCaptionIdle: {
    color: '#94A3B8',
  },
  gradeGridTextActive: {
    color: '#FFFFFF',
    fontStyle: 'italic',
  },
  gradeGridTextIdle: {
    color: '#E5E7EB',
  },
  choiceModalCard: {
    backgroundColor: '#181B22',
    borderColor: '#2E3545',
    borderRadius: 20,
    borderWidth: 1,
    padding: 18,
    gap: 10,
  },
  choicePrimaryButton: {
    minHeight: 46,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  choicePrimaryButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  choiceSecondaryButton: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    backgroundColor: '#242934',
    borderColor: '#363E50',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  choiceSecondaryText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
  },
  choiceCancelButton: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  choiceCancelText: {
    color: '#9CA3AF',
    fontSize: 14,
    fontWeight: '600',
  },
  stepModalScroll: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  stepFormCard: {
    backgroundColor: '#181B22',
    borderColor: '#2E3545',
    borderRadius: 20,
    borderWidth: 1,
    padding: 18,
    overflow: 'hidden',
  },
  pressed: {
    opacity: 0.78,
  },
});
