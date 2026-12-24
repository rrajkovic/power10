import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { toBytes } from './photos';
import { useSession } from './session';
import { supabase } from './supabase';

// Profile photos. They're private: only you and your teammates can open one,
// through a temporary link.

const LINK_SECONDS = 60 * 60;
// Shown at most 64 points wide, so this is sharp on every phone.
const SIZE = 384;

// A list shows many photos at once. Everything asked for in the same moment
// goes to the server as one request.
let waiting: { path: string; done: (url: string | null) => void }[] = [];

function photoLink(path: string): Promise<string | null> {
  return new Promise((resolve) => {
    waiting.push({ path, done: resolve });
    if (waiting.length > 1) return;
    setTimeout(async () => {
      const batch = waiting;
      waiting = [];
      const paths = [...new Set(batch.map((item) => item.path))];
      const { data } = await supabase.storage.from('avatars').createSignedUrls(paths, LINK_SECONDS);
      const links = new Map((data ?? []).map((item) => [item.path, item.signedUrl]));
      for (const item of batch) item.done(links.get(item.path) || null);
    }, 10);
  });
}

// The link to a profile photo, or null while loading or if there isn't one.
export function useAvatarUrl(path: string | null | undefined): string | null {
  const query = useQuery({
    queryKey: ['avatar_url', path],
    enabled: !!path,
    // Ask for a fresh link before the old one runs out.
    staleTime: (LINK_SECONDS - 600) * 1000,
    queryFn: () => photoLink(path!),
  });
  return path ? (query.data ?? null) : null;
}

// Your own profile: the name and photo teammates see.
export function useMyProfile() {
  const { session } = useSession();
  const userId = session?.user.id;
  return useQuery({
    queryKey: ['my_profile', userId],
    enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('profiles')
        .select('name, avatar_path')
        .eq('id', userId!)
        .single();
      if (error) throw error;
      return data;
    },
  });
}

// Lets you pick a photo, crops it to a square and saves it. Pass 'remove' to
// go back to initials.
export function useChangeAvatar() {
  const { session } = useSession();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (action: 'pick' | 'remove') => {
      const userId = session!.user.id;
      const before = await supabase.from('profiles').select('avatar_path').eq('id', userId).single();
      if (before.error) throw before.error;
      const oldPath = before.data.avatar_path;

      let path: string | null = null;
      if (action === 'pick') {
        const picked = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          allowsEditing: true,
          aspect: [1, 1],
          quality: 1,
        });
        if (picked.canceled) return;
        const asset = picked.assets[0];
        // Browsers don't offer cropping, so cut the middle square ourselves.
        const side = Math.min(asset.width, asset.height);
        const image = await ImageManipulator.manipulate(asset.uri)
          .crop({
            originX: Math.floor((asset.width - side) / 2),
            originY: Math.floor((asset.height - side) / 2),
            width: side,
            height: side,
          })
          .resize({ width: SIZE, height: SIZE })
          .renderAsync();
        const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.8, base64: true });

        // A new name each time, so nobody keeps seeing the old photo.
        path = `${userId}/${Date.now()}.jpg`;
        const upload = await supabase.storage
          .from('avatars')
          .upload(path, toBytes(saved.base64!).buffer as ArrayBuffer, { contentType: 'image/jpeg' });
        if (upload.error) throw upload.error;
      }

      const { error } = await supabase.from('profiles').update({ avatar_path: path }).eq('id', userId);
      if (error) throw error;
      if (oldPath) await supabase.storage.from('avatars').remove([oldPath]);
    },
    // Names and photos show up all over the app.
    onSuccess: () => queryClient.invalidateQueries(),
  });
}
