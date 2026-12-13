/** 在可信入站阶段只标注一次，后续回放与整理复用同一引用。显示名不参与身份判定。 */
export declare function attributedQuote(body: string | null, name: unknown, self?: boolean): string | null;
