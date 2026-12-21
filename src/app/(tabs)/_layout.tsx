import React from 'react';
import { Tabs } from 'expo-router/js-tabs';
import {
  BoulderIcon,
  GiroIcon,
  HomeIcon,
  WallIcon,
} from '@/screens/shared/icons';
import { useThemeColors } from '@/theme';

export default function TabsLayout() {
  const colors = useThemeColors();

  return (
    <Tabs
      screenOptions={{
        animation: 'none',
        headerShown: true,
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.text,
        headerTitleAlign: 'left',
        headerTitleStyle: {
          fontSize: 22,
          fontWeight: '800',
          color: colors.text,
        },
        headerShadowVisible: false,
        tabBarActiveTintColor: colors.accentCta,
        tabBarInactiveTintColor: colors.tabBarInactive,
        tabBarStyle: {
          backgroundColor: colors.tabBarBg,
          borderTopColor: colors.tabBarBorder,
          borderTopWidth: 1,
        },
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '600',
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          tabBarLabel: 'Home',
          tabBarIcon: ({ color, size }) => <HomeIcon color={color} size={size} />,
        }}
      />
      <Tabs.Screen
        name="boulder"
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
