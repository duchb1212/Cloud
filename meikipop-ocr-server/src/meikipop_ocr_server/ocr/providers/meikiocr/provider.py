import logging
import re
from typing import List, Optional

import cv2
import numpy as np
from PIL import Image

# Import the MeikiOCR library
from meikiocr import MeikiOCR

# Import the "contract" classes from your application's interface
from meikipop_ocr_server.ocr.interface import BoundingBox, OcrProvider, Paragraph, Word
from meikipop_ocr_server.ocr.providers.postprocessing import group_lines_into_paragraphs

logger = logging.getLogger(__name__)

# --- pipeline configuration ---
# These thresholds are passed to the library's run_ocr method.
DET_CONFIDENCE_THRESHOLD = 0.3
REC_CONFIDENCE_THRESHOLD = 0.1
SUPPLEMENTAL_REC_CONFIDENCE = 0.65

JAPANESE_REGEX = re.compile(r'[\u3005\u3040-\u309F\u30A0-\u30FF\u3400-\u4DBF\u4E00-\u9FFF]')


class MeikiOcrProvider(OcrProvider):
    """
    An OCR provider that uses the high-performance meikiocr library.
    This provider is specifically optimized for recognizing Japanese text from video games.
    """
    NAME = "meikiocr (local)"

    def __init__(self):
        """
        Initializes the provider by creating an instance of the MeikiOCR client.
        The library handles the model downloading and session management internally.
        """
        logger.info(f"initializing {self.NAME} provider...")
        self.ocr_client = None
        try:
            self.ocr_client = MeikiOCR()
            logger.info(f"{self.NAME} initialized successfully, running on: {self.ocr_client.active_provider}")

        except Exception:
            logger.exception("MeikiOCR model initialization failed")
            raise RuntimeError("MeikiOCR models could not be initialized") from None

    def scan(self, image: Image.Image) -> Optional[List[Paragraph]]:
        """
        Performs OCR on the given image by calling the meikiocr library.
        """
        if not self.ocr_client:
            logger.error(f"{self.NAME} was not initialized correctly. Cannot perform scan.")
            return None

        try:
            # MeikiOCR.run_ocr documents and consumes OpenCV BGR input.
            image_np_bgr = np.array(image.convert("RGB"))[:, :, ::-1].copy()
            img_height, img_width = image_np_bgr.shape[:2]

            if img_width == 0 or img_height == 0:
                logger.error("invalid image dimensions received.")
                return None

            # --- 1. Run the entire OCR pipeline with a single library call ---
            ocr_results = self.ocr_client.run_ocr(
                image_np_bgr,
                det_threshold=DET_CONFIDENCE_THRESHOLD,
                rec_threshold=REC_CONFIDENCE_THRESHOLD,
                punct_conf_factor=0.2
            )
            ocr_results.extend(self._supplement_isolated_glyphs(image_np_bgr, ocr_results))

            # --- 2. Transform the library's output to MeikiPop's format ---
            return self._to_meikipop_paragraphs(ocr_results, img_width, img_height)

        except Exception as e:
            logger.error(f"an error occurred in {self.NAME}: {e}", exc_info=True)
            return None  # returning none indicates a failure.

    def _supplement_isolated_glyphs(self, image_np_bgr: np.ndarray, existing_results: list) -> list:
        """
        Recovers clear isolated characters (such as kana/kanji charts, flashcards, or UI labels)
        missed by the line-oriented RT-DETR detector.
        """
        if not hasattr(self.ocr_client, "_process_recognition_pipeline"):
            return []

        img_h, img_w = image_np_bgr.shape[:2]
        gray = cv2.cvtColor(image_np_bgr, cv2.COLOR_BGR2GRAY)

        existing_boxes = []
        for res in existing_results:
            text = res.get("text", "").strip()
            chars = res.get("chars", [])
            if text and chars and JAPANESE_REGEX.search(text):
                x1 = min(c["bbox"][0] for c in chars)
                y1 = min(c["bbox"][1] for c in chars)
                x2 = max(c["bbox"][2] for c in chars)
                y2 = max(c["bbox"][3] for c in chars)
                existing_boxes.append((x1, y1, x2, y2))

        _, binary_dark = cv2.threshold(gray, 105, 255, cv2.THRESH_BINARY_INV)
        kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (22, 12))
        closed = cv2.morphologyEx(binary_dark, cv2.MORPH_CLOSE, kernel)
        contours, _ = cv2.findContours(closed, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)

        candidate_boxes = []
        for cnt in contours:
            x, y, w, h = cv2.boundingRect(cnt)
            if h < 18 or h > int(img_h * 0.22) or w < 14 or w > int(img_w * 0.45):
                continue
            if w / float(h) > 6.0 or h / float(w) > 2.2:
                continue

            patch = gray[max(0, y - 4):min(img_h, y + h + 4), max(0, x - 4):min(img_w, x + w + 4)]
            if patch.size == 0 or np.percentile(patch, 85) < 190 or np.percentile(patch, 10) > 85:
                continue

            dark_ratio = float(np.mean(gray[y:y + h, x:x + w] <= 115))
            if dark_ratio < 0.08 or dark_ratio > 0.68:
                continue

            pad_y = max(4, int(h * 0.14))
            target_h = min(img_h, y + h + pad_y) - max(0, y - pad_y)
            pad_x = max(8, int((target_h * 1.25 - w) / 2) + 4) if w <= target_h else max(6, int(w * 0.18))
            bx1 = max(0, x - pad_x)
            by1 = max(0, y - pad_y)
            bx2 = min(img_w, x + w + pad_x)
            by2 = min(img_h, y + h + pad_y)

            area = float((bx2 - bx1) * (by2 - by1))
            if area <= 0:
                continue
            overlaps = False
            for ex1, ey1, ex2, ey2 in existing_boxes:
                ix1, iy1 = max(bx1, ex1), max(by1, ey1)
                ix2, iy2 = min(bx2, ex2), min(by2, ey2)
                if ix2 > ix1 and iy2 > iy1 and ((ix2 - ix1) * (iy2 - iy1)) / area > 0.25:
                    overlaps = True
                    break
            if not overlaps:
                candidate_boxes.append({"bbox": [bx1, by1, bx2, by2], "conf": 0.9})

        if not candidate_boxes or len(candidate_boxes) > 120:
            return []

        candidate_boxes.sort(key=lambda b: (b["bbox"][1] // 32, b["bbox"][0]))
        extra_raw = [{"text": "", "chars": [], "is_vertical": False} for _ in range(len(candidate_boxes))]
        h_indices = list(range(len(candidate_boxes)))
        self.ocr_client._process_recognition_pipeline(
            image_np_bgr,
            candidate_boxes,
            h_indices,
            extra_raw,
            0.35,
            0.5,
            False,
        )
        accepted = []
        for res in extra_raw:
            text = res.get("text", "").strip()
            chars = res.get("chars", [])
            if not text or not chars or not JAPANESE_REGEX.search(text):
                continue
            avg_conf = sum(c.get("conf", 0.0) for c in chars) / len(chars)
            if avg_conf >= SUPPLEMENTAL_REC_CONFIDENCE:
                accepted.append(res)
        return accepted

    def _to_normalized_bbox(self, bbox_pixels: list, img_width: int, img_height: int) -> BoundingBox:
        """converts an [x1, y1, x2, y2] pixel bbox to a normalized meikipop BoundingBox."""
        x1, y1, x2, y2 = bbox_pixels
        x1, x2 = max(0, min(img_width, x1)), max(0, min(img_width, x2))
        y1, y2 = max(0, min(img_height, y1)), max(0, min(img_height, y2))
        if x2 < x1 or y2 < y1:
            raise ValueError("OCR returned an inverted bounding box")
        box_w, box_h = x2 - x1, y2 - y1

        center_x = (x1 + box_w / 2) / img_width
        center_y = (y1 + box_h / 2) / img_height
        norm_w = box_w / img_width
        norm_h = box_h / img_height

        return BoundingBox(center_x, center_y, norm_w, norm_h)

    def _to_meikipop_paragraphs(self, ocr_results: list, img_width: int, img_height: int) -> List[Paragraph]:
        """converts the final meikiocr result list into meikipop's Paragraph format."""
        lines: List[Paragraph] = []
        for line_result in ocr_results:
            chars = [c for c in line_result.get("chars", []) if c.get("char") and c.get("char") != "\ufffd"]
            full_text = "".join(c["char"] for c in chars).strip()
            if not full_text or not chars or not JAPANESE_REGEX.search(full_text):
                continue

            # create word objects for each character (best for precise lookups).
            words_in_line: List[Word] = []
            for char_info in chars:
                char_box = self._to_normalized_bbox(char_info['bbox'], img_width, img_height)
                words_in_line.append(Word(text=char_info['char'], separator="", box=char_box))

            # meikiocr doesn't provide a line-level box, so we must compute it
            # by finding the union of all character boxes in the line.
            min_x = min(c['bbox'][0] for c in chars)
            min_y = min(c['bbox'][1] for c in chars)
            max_x = max(c['bbox'][2] for c in chars)
            max_y = max(c['bbox'][3] for c in chars)
            line_box = self._to_normalized_bbox([min_x, min_y, max_x, max_y], img_width, img_height)

            line = Paragraph(
                full_text=full_text,
                words=words_in_line,
                box=line_box,
                is_vertical=line_box.width * 1.5 < line_box.height
            )
            lines.append(line)

        return group_lines_into_paragraphs(lines)
