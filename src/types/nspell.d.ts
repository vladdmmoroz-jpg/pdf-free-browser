declare module 'nspell' {
  interface NSpellInstance {
    correct(word: string): boolean;
    suggest(word: string): string[];
    add(word: string, model?: string): NSpellInstance;
    remove(word: string): NSpellInstance;
    personal(dic: string): NSpellInstance;
  }

  function nspell(
    aff: string | Uint8Array | {aff: string | Uint8Array; dic?: string | Uint8Array},
    dic?: string | Uint8Array,
  ): NSpellInstance;

  export default nspell;
}
