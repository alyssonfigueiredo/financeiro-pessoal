import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { HORA_DO_AVISO, planejarAvisos } from '@/core/avisos';
import { hojeISO } from '@/core/datas';
import type { Db } from '@/core/db/tipos';

// Só notificações locais, agendadas no próprio aparelho. Nenhum servidor de push.

const disponivel = Platform.OS !== 'web';

export async function pedirPermissao(): Promise<boolean> {
  if (!disponivel) return false;
  const atual = await Notifications.getPermissionsAsync();
  if (atual.granted) return true;
  return (await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowSound: true, allowBadge: false } })).granted;
}

export async function cancelarAvisos(): Promise<void> {
  if (disponivel) await Notifications.cancelAllScheduledNotificationsAsync();
}

/** Refaz a agenda inteira a partir do que está no banco. Devolve quantos avisos ficaram agendados. */
export async function reagendarAvisos(db: Db): Promise<number> {
  if (!disponivel) return 0;
  const avisos = await planejarAvisos(db, hojeISO());
  await Notifications.cancelAllScheduledNotificationsAsync();
  for (const a of avisos) {
    const [ano, mes, dia] = a.dia.split('-').map(Number);
    await Notifications.scheduleNotificationAsync({
      identifier: a.id,
      content: { title: a.titulo, body: a.corpo },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(ano, mes - 1, dia, HORA_DO_AVISO, 0, 0) },
    });
  }
  return avisos.length;
}
