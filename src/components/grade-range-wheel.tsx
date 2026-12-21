import * as Haptics from 'expo-haptics';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  FlatList,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Svg, {
  Defs,
  LinearGradient,
  RadialGradient,
  Rect,
  Stop,
} from 'react-native-svg';

import type { FontGrade } from '@/types/climbing';
import { compareFontGrades, GRADED_FONT_GRADES } from '@/utils/font-grades';

export interface GradeRangeWheelProps {
  minGrade: FontGrade;
  maxGrade: FontGrade;
  onChangeRange: (min: FontGrade, max: FontGrade) => void;
}

const ITEM_HEIGHT = 76;
const VISIBLE_ITEMS = 3;
const WHEEL_HEIGHT = ITEM_HEIGHT * VISIBLE_ITEMS; // 228
const BOX_WIDTH = 90;
const BOX_HEIGHT = 82;
const WHEEL_COLUMN_WIDTH = 136;

const GRADE_ITEMS: FontGrade[] = [...GRADED_FONT_GRADES];

function clampIndex(index: number): number {
  return Math.max(0, Math.min(GRADE_ITEMS.length - 1, index));
}

function getGradeIndex(grade: FontGrade): number {
  const index = GRADE_ITEMS.indexOf(grade);
  return index >= 0 ? index : 0;
}

interface SingleGradeWheelProps {
  value: FontGrade;
  accessibilityLabel: string;
  glowId: string;
  onSelect: (grade: FontGrade) => void;
}

function SingleGradeWheel({
  value,
  accessibilityLabel,
  glowId,
  onSelect,
}: SingleGradeWheelProps) {
  const targetIndex = getGradeIndex(value);
  const listRef = useRef<FlatList<FontGrade>>(null);
  const [highlightedIndex, setHighlightedIndex] = useState(targetIndex);
  const lastCommittedIndexRef = useRef(targetIndex);
  const hasMountedRef = useRef(false);
  const isMomentumRef = useRef(false);
  const dragCommitTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );

  const clearPendingDragCommit = useCallback(() => {
    if (dragCommitTimeoutRef.current !== null) {
      clearTimeout(dragCommitTimeoutRef.current);
      dragCommitTimeoutRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearPendingDragCommit();
    };
  }, [clearPendingDragCommit]);

  useEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      lastCommittedIndexRef.current = targetIndex;
      setHighlightedIndex(targetIndex);
      return;
    }

    if (targetIndex !== lastCommittedIndexRef.current) {
      lastCommittedIndexRef.current = targetIndex;
      setHighlightedIndex(targetIndex);
      listRef.current?.scrollToOffset({
        offset: targetIndex * ITEM_HEIGHT,
        animated: true,
      });
    }
  }, [targetIndex]);

  const commitOffset = useCallback(
    (offsetY: number) => {
      const nextIndex = clampIndex(Math.round(offsetY / ITEM_HEIGHT));
      setHighlightedIndex(nextIndex);
      if (nextIndex !== lastCommittedIndexRef.current) {
        lastCommittedIndexRef.current = nextIndex;
        onSelect(GRADE_ITEMS[nextIndex]);
      }
    },
    [onSelect]
  );

  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const nextIndex = clampIndex(
        Math.round(event.nativeEvent.contentOffset.y / ITEM_HEIGHT)
      );
      setHighlightedIndex((prev) => (prev === nextIndex ? prev : nextIndex));
    },
    []
  );

  const handleScrollBeginDrag = useCallback(() => {
    isMomentumRef.current = false;
    clearPendingDragCommit();
  }, [clearPendingDragCommit]);

  const handleMomentumScrollBegin = useCallback(() => {
    isMomentumRef.current = true;
    clearPendingDragCommit();
  }, [clearPendingDragCommit]);

  const handleScrollEndDrag = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const offsetY = event.nativeEvent.contentOffset.y;
      clearPendingDragCommit();
      dragCommitTimeoutRef.current = setTimeout(() => {
        dragCommitTimeoutRef.current = null;
        if (!isMomentumRef.current) {
          commitOffset(offsetY);
        }
      }, 65);
    },
    [clearPendingDragCommit, commitOffset]
  );

  const handleMomentumScrollEnd = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      isMomentumRef.current = false;
      clearPendingDragCommit();
      commitOffset(event.nativeEvent.contentOffset.y);
    },
    [clearPendingDragCommit, commitOffset]
  );

  const handlePressItem = useCallback(
    (index: number) => {
      clearPendingDragCommit();
      setHighlightedIndex(index);
      listRef.current?.scrollToOffset({
        offset: index * ITEM_HEIGHT,
        animated: true,
      });
      if (index !== lastCommittedIndexRef.current) {
        lastCommittedIndexRef.current = index;
        onSelect(GRADE_ITEMS[index]);
      }
    },
    [clearPendingDragCommit, onSelect]
  );

  const getItemLayout = useCallback(
    (_: ArrayLike<FontGrade> | null | undefined, index: number) => ({
      length: ITEM_HEIGHT,
      offset: ITEM_HEIGHT * index,
      index,
    }),
    []
  );

  const renderItem = useCallback(
    ({ item, index }: { item: FontGrade; index: number }) => {
      const isSelected = index === highlightedIndex;
      return (
        <Pressable
          onPress={() => handlePressItem(index)}
          style={styles.wheelItem}
          accessibilityRole="button"
          accessibilityLabel={`${accessibilityLabel}: grado ${item}`}
          accessibilityState={{ selected: isSelected }}
        >
          <Text
            numberOfLines={1}
            style={[
              styles.gradeText,
              isSelected ? styles.gradeTextSelected : styles.gradeTextMuted,
            ]}
          >
            {item}
          </Text>
        </Pressable>
      );
    },
    [accessibilityLabel, handlePressItem, highlightedIndex]
  );

  return (
    <View style={styles.wheelColumn}>
      <View pointerEvents="none" style={styles.glowBackdrop}>
        <Svg width={WHEEL_COLUMN_WIDTH} height={WHEEL_HEIGHT}>
          <Defs>
            <RadialGradient id={glowId} cx="50%" cy="50%" rx="50%" ry="42%">
              <Stop offset="0%" stopColor="#94A3C8" stopOpacity={0.28} />
              <Stop offset="55%" stopColor="#647494" stopOpacity={0.12} />
              <Stop offset="100%" stopColor="#111318" stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Rect
            x="0"
            y="0"
            width={WHEEL_COLUMN_WIDTH}
            height={WHEEL_HEIGHT}
            fill={`url(#${glowId})`}
          />
        </Svg>
      </View>

      <View pointerEvents="none" style={styles.selectionBox} />

      <FlatList
        ref={listRef}
        data={GRADE_ITEMS}
        keyExtractor={(item) => item}
        renderItem={renderItem}
        getItemLayout={getItemLayout}
        initialScrollIndex={targetIndex}
        initialNumToRender={GRADE_ITEMS.length}
        snapToInterval={ITEM_HEIGHT}
        decelerationRate="fast"
        showsVerticalScrollIndicator={false}
        nestedScrollEnabled
        scrollEventThrottle={16}
        onScroll={handleScroll}
        onScrollBeginDrag={handleScrollBeginDrag}
        onScrollEndDrag={handleScrollEndDrag}
        onMomentumScrollBegin={handleMomentumScrollBegin}
        onMomentumScrollEnd={handleMomentumScrollEnd}
        contentContainerStyle={styles.listContent}
        style={styles.list}
        accessibilityLabel={accessibilityLabel}
      />
    </View>
  );
}

export function GradeRangeWheel({
  minGrade,
  maxGrade,
  onChangeRange,
}: GradeRangeWheelProps) {
  const handleSelectMin = useCallback(
    (nextMin: FontGrade) => {
      if (nextMin === minGrade) {
        return;
      }
      void Haptics.selectionAsync();
      if (compareFontGrades(nextMin, maxGrade) > 0) {
        onChangeRange(nextMin, nextMin);
        return;
      }
      onChangeRange(nextMin, maxGrade);
    },
    [maxGrade, minGrade, onChangeRange]
  );

  const handleSelectMax = useCallback(
    (nextMax: FontGrade) => {
      if (nextMax === maxGrade) {
        return;
      }
      void Haptics.selectionAsync();
      if (compareFontGrades(nextMax, minGrade) < 0) {
        onChangeRange(nextMax, nextMax);
        return;
      }
      onChangeRange(minGrade, nextMax);
    },
    [maxGrade, minGrade, onChangeRange]
  );

  return (
    <View style={styles.container}>
      <SingleGradeWheel
        value={minGrade}
        accessibilityLabel="Grado minimo"
        glowId="gradeWheelMinGlow"
        onSelect={handleSelectMin}
      />

      <Text style={styles.separatorLabel} accessibilityElementsHidden>
        A
      </Text>

      <SingleGradeWheel
        value={maxGrade}
        accessibilityLabel="Grado massimo"
        glowId="gradeWheelMaxGlow"
        onSelect={handleSelectMax}
      />

      <View pointerEvents="none" style={styles.topFade}>
        <Svg width="100%" height="100%">
          <Defs>
            <LinearGradient id="wheelTopFade" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0%" stopColor="#111318" stopOpacity={0.92} />
              <Stop offset="100%" stopColor="#111318" stopOpacity={0} />
            </LinearGradient>
          </Defs>
          <Rect x="0" y="0" width="100%" height="100%" fill="url(#wheelTopFade)" />
        </Svg>
      </View>

      <View pointerEvents="none" style={styles.bottomFade}>
        <Svg width="100%" height="100%">
          <Defs>
            <LinearGradient id="wheelBottomFade" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0%" stopColor="#111318" stopOpacity={0} />
              <Stop offset="100%" stopColor="#111318" stopOpacity={0.92} />
            </LinearGradient>
          </Defs>
          <Rect
            x="0"
            y="0"
            width="100%"
            height="100%"
            fill="url(#wheelBottomFade)"
          />
        </Svg>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    height: WHEEL_HEIGHT,
    backgroundColor: '#111318',
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  wheelColumn: {
    width: WHEEL_COLUMN_WIDTH,
    height: WHEEL_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  glowBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectionBox: {
    position: 'absolute',
    width: BOX_WIDTH,
    height: BOX_HEIGHT,
    borderRadius: 16,
    backgroundColor: '#212532',
    borderWidth: 1.2,
    borderColor: '#485068',
    shadowColor: '#94A3C8',
    shadowOpacity: 0.22,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 0 },
    elevation: 6,
  },
  list: {
    width: WHEEL_COLUMN_WIDTH,
    height: WHEEL_HEIGHT,
  },
  listContent: {
    paddingVertical: ITEM_HEIGHT,
  },
  wheelItem: {
    height: ITEM_HEIGHT,
    minWidth: BOX_WIDTH,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  gradeText: {
    textAlign: 'center',
    paddingHorizontal: 6,
  },
  gradeTextSelected: {
    fontSize: 30,
    fontWeight: '900',
    fontStyle: 'italic',
    color: '#FFFFFF',
    letterSpacing: -0.6,
  },
  gradeTextMuted: {
    fontSize: 22,
    fontWeight: '800',
    fontStyle: 'italic',
    color: '#4E5468',
  },
  separatorLabel: {
    fontSize: 15,
    fontWeight: '700',
    color: '#7E859B',
    width: 42,
    textAlign: 'center',
  },
  topFade: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 28,
  },
  bottomFade: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 28,
  },
});
