ALTER TABLE predictions
ADD COLUMN IF NOT EXISTS predicted_final_score DECIMAL(5,2) NULL AFTER performance_id;

ALTER TABLE predictions
MODIFY COLUMN predicted_final_score DECIMAL(5,2) NULL;
