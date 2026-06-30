-- 0097_collection_prompt_fields.sql
-- The creator's headline question (prompt) was passed but never stored;
-- fields lets a feedback collection request structured replies. Both nullable.
ALTER TABLE collections ADD COLUMN prompt TEXT;
ALTER TABLE collections ADD COLUMN fields TEXT; -- JSON: [{id,label,type,options?,required}]
