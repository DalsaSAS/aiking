import React from 'react';
import { Tabs } from 'expo-router/js-tabs';
import { BoulderIcon, GiroIcon, WallIcon } from '@/screens/shared/icons';
import { useThemeColors } from '@/theme';

export default function TabsLayout() {
  const colors = useThemeColors();

  return (
    <Tabs
      screenOptions={{
        animation: 'none',
        headerShown: true,
        headerStyle: { backgroundColor: colors.card },
        headerTintColor: colors.text,
        headerShadowVisible: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.mutedText,
        tabBarStyle: {
          backgroundColor: colors.card,
          borderTopColor: colors.border,
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Boulder',
          tabBarLabel: 'Boulder',
          tabBarIcon: ({ color, size }) => (
            <BoulderIcon color={color} size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="giri"
        options={{
          title: 'Giri',
          tabBarLabel: 'Giri',
          tabBarIcon: ({ color, size }) => <GiroIcon color={color} size={size} />,
        }}
      />
      <Tabs.Screen
        name="wall"
        options={{
          title: 'Muro & Backup',
          tabBarLabel: 'Muro',
          tabBarIcon: ({ color, size }) => <WallIcon color={color} size={size} />,
        }}
      />
    </Tabs>
  );
}
