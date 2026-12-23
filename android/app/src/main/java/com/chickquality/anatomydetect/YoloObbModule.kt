package com.chickquality.anatomydetect

import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import android.content.ContentValues
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Typeface
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import androidx.exifinterface.media.ExifInterface
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.InputStream
import java.nio.FloatBuffer
import java.util.concurrent.Executors
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin

class YoloObbModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    companion object {
        private const val MODEL_ASSET_PATH = "models/best.onnx"
        private const val MODEL_ID = "yolo26m"
        private const val INPUT_SIZE = 960
        private const val MAX_RENDER_DIM = 1600
        private val CLASS_NAMES = arrayOf("bv_cut", "es_cut", "tr_cut")
    }

    private val executor = Executors.newSingleThreadExecutor()

    @Volatile
    private var ortEnv: OrtEnvironment? = null

    @Volatile
    private var ortSession: OrtSession? = null

    @Volatile
    private var inputName: String = "images"

    override fun getName(): String = "YoloObbDetector"

    @ReactMethod
    fun saveToGallery(imageUri: String, promise: Promise) {
        executor.execute {
            try {
                val fileName = "AnatomyDetect_${System.currentTimeMillis()}.jpg"
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    val resolver = reactContext.contentResolver
                    val values = ContentValues().apply {
                        put(MediaStore.Images.Media.DISPLAY_NAME, fileName)
                        put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg")
                        put(
                            MediaStore.Images.Media.RELATIVE_PATH,
                            "${Environment.DIRECTORY_PICTURES}/AnatomyDetect"
                        )
                        put(MediaStore.Images.Media.IS_PENDING, 1)
                    }
                    val targetUri = resolver.insert(
                        MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
                        values
                    ) ?: throw IllegalStateException("MediaStore insert returned null")

                    try {
                        openImageStream(imageUri).use { input ->
                            resolver.openOutputStream(targetUri)?.use { output ->
                                input.copyTo(output, bufferSize = 64 * 1024)
                                output.flush()
                            } ?: throw IllegalStateException("Cannot open MediaStore output stream")
                        }
                        values.clear()
                        values.put(MediaStore.Images.Media.IS_PENDING, 0)
                        resolver.update(targetUri, values, null, null)
                        promise.resolve(targetUri.toString())
                    } catch (e: Throwable) {
                        try {
                            resolver.delete(targetUri, null, null)
                        } catch (_: Throwable) {
                        }
                        throw e
                    }
                } else {
                    @Suppress("DEPRECATION")
                    val picturesDir = Environment.getExternalStoragePublicDirectory(
                        Environment.DIRECTORY_PICTURES
                    )
                    val outDir = File(picturesDir, "AnatomyDetect")
                    if (!outDir.exists()) outDir.mkdirs()
                    val outFile = File(outDir, fileName)
                    openImageStream(imageUri).use { input ->
                        FileOutputStream(outFile).use { output ->
                            input.copyTo(output, bufferSize = 64 * 1024)
                            output.flush()
                        }
                    }
                    MediaScannerConnection.scanFile(
                        reactContext,
                        arrayOf(outFile.absolutePath),
                        arrayOf("image/jpeg"),
                        null
                    )
                    promise.resolve("file://${outFile.absolutePath}")
                }
            } catch (e: Throwable) {
                promise.reject(
                    "SAVE_TO_GALLERY_ERROR",
                    e.message ?: "Failed to save image to gallery",
                    e
                )
            }
        }
    }

    private fun classColorInt(label: String): Int = when (label) {
        "bv_cut" -> Color.rgb(232, 64, 64)   // #E84040
        "es_cut" -> Color.rgb(33, 150, 243)  // #2196F3
        "tr_cut" -> Color.rgb(255, 152, 0)   // #FF9800
        else -> Color.rgb(156, 39, 176)      // #9C27B0
    }

    private fun ensureSession(): Pair<OrtEnvironment, OrtSession> {
        val existingEnv = ortEnv
        val existingSession = ortSession
        if (existingEnv != null && existingSession != null) {
            return existingEnv to existingSession
        }

        val modelFile = ensureModelFileOnDisk()
        val env = OrtEnvironment.getEnvironment()
        val options = OrtSession.SessionOptions().apply {
            setIntraOpNumThreads(4)
            setOptimizationLevel(OrtSession.SessionOptions.OptLevel.ALL_OPT)
        }
        val session = env.createSession(modelFile.absolutePath, options)
        inputName = session.inputNames.firstOrNull() ?: "images"
        ortEnv = env
        ortSession = session
        return env to session
    }

    private fun ensureModelFileOnDisk(): File {
        val outDir = File(reactContext.filesDir, "models")
        if (!outDir.exists()) outDir.mkdirs()
        val outFile = File(outDir, "best.onnx")

        val assetSize = try {
            reactContext.assets.openFd(MODEL_ASSET_PATH).use { it.length }
        } catch (_: Exception) {
            -1L
        }

        if (outFile.exists() && outFile.length() > 0 && (assetSize <= 0 || outFile.length() == assetSize)) {
            return outFile
        }

        val tmpFile = File(outDir, "best.onnx.tmp")
        reactContext.assets.open(MODEL_ASSET_PATH).use { input ->
            FileOutputStream(tmpFile).use { output ->
                val buffer = ByteArray(1024 * 1024)
                while (true) {
                    val read = input.read(buffer)
                    if (read <= 0) break
                    output.write(buffer, 0, read)
                }
                output.flush()
            }
        }
        if (outFile.exists()) outFile.delete()
        if (!tmpFile.renameTo(outFile)) {
            tmpFile.copyTo(outFile, overwrite = true)
            tmpFile.delete()
        }
        return outFile
    }

    @ReactMethod
    fun detect(imageUri: String, confThreshold: Double, iouThreshold: Double, promise: Promise) {
        executor.execute {
            var bitmap: Bitmap? = null
            try {
                val (env, session) = ensureSession()
                val loaded = loadOrientedBitmap(imageUri)
                val origWidth = loaded.origWidth
                val origHeight = loaded.origHeight
                bitmap = loaded.bitmap

                val bw = bitmap.width
                val bh = bitmap.height
                val scale = min(INPUT_SIZE.toFloat() / bw, INPUT_SIZE.toFloat() / bh)
                val newW = (bw * scale).roundToInt()
                val newH = (bh * scale).roundToInt()
                val padX = (INPUT_SIZE - newW) / 2f
                val padY = (INPUT_SIZE - newH) / 2f

                val letterbox = Bitmap.createBitmap(INPUT_SIZE, INPUT_SIZE, Bitmap.Config.ARGB_8888)
                val canvas = Canvas(letterbox)
                canvas.drawColor(Color.rgb(114, 114, 114))
                val scaled = Bitmap.createScaledBitmap(bitmap, newW, newH, true)
                val paint = Paint(Paint.FILTER_BITMAP_FLAG)
                canvas.drawBitmap(
                    scaled,
                    (padX - 0.1f).roundToInt().toFloat(),
                    (padY - 0.1f).roundToInt().toFloat(),
                    paint
                )
                if (scaled !== bitmap) scaled.recycle()

                val pixels = IntArray(INPUT_SIZE * INPUT_SIZE)
                letterbox.getPixels(pixels, 0, INPUT_SIZE, 0, 0, INPUT_SIZE, INPUT_SIZE)
                letterbox.recycle()

                val planeSize = INPUT_SIZE * INPUT_SIZE
                val floatBuffer = FloatBuffer.allocate(3 * planeSize)
                val arr = floatBuffer.array()
                val inv255 = 1f / 255f
                for (i in 0 until planeSize) {
                    val p = pixels[i]
                    arr[i] = ((p ushr 16) and 0xFF) * inv255
                    arr[planeSize + i] = ((p ushr 8) and 0xFF) * inv255
                    arr[2 * planeSize + i] = (p and 0xFF) * inv255
                }
                floatBuffer.rewind()

                val shape = longArrayOf(1L, 3L, INPUT_SIZE.toLong(), INPUT_SIZE.toLong())
                val rawDetections: List<ObbDet>
                OnnxTensor.createTensor(env, floatBuffer, shape).use { inputTensor ->
                    session.run(mapOf(inputName to inputTensor)).use { results ->
                        val outTensor = results[0] as OnnxTensor
                        val outShape = outTensor.info.shape
                        val outBuf = outTensor.floatBuffer
                        val scaleXToOrig = origWidth.toFloat() / bw.toFloat()
                        val scaleYToOrig = origHeight.toFloat() / bh.toFloat()
                        rawDetections = parseObbOutput(
                            outBuf = outBuf,
                            outShape = outShape,
                            confThreshold = confThreshold.toFloat(),
                            padX = padX,
                            padY = padY,
                            scale = scale,
                            scaleXToOrig = scaleXToOrig,
                            scaleYToOrig = scaleYToOrig,
                            origWidth = origWidth,
                            origHeight = origHeight,
                        )
                    }
                }

                val kept = rotatedNms(rawDetections, iouThreshold.toFloat())

                // Render OBB polygons + leader lines + corner labels onto a permanent JPEG
                // so History and Download both have the exact annotated result offline.
                val annotatedUri = renderAndSaveAnnotatedBitmap(
                    sourceBitmap = bitmap,
                    origWidth = origWidth,
                    origHeight = origHeight,
                    detections = kept,
                )

                val detectionsArray = Arguments.createArray()
                for (det in kept) {
                    val item = Arguments.createMap()
                    item.putInt("class_id", det.classId)
                    item.putString(
                        "label",
                        CLASS_NAMES.getOrElse(det.classId) { det.classId.toString() }
                    )
                    item.putDouble("confidence", det.confidence.toDouble())

                    val boxArr = Arguments.createArray()
                    boxArr.pushDouble(det.box[0].toDouble())
                    boxArr.pushDouble(det.box[1].toDouble())
                    boxArr.pushDouble(det.box[2].toDouble())
                    boxArr.pushDouble(det.box[3].toDouble())
                    item.putArray("box", boxArr)

                    val polyArr = Arguments.createArray()
                    for (v in det.polygon) {
                        polyArr.pushDouble(v.toDouble())
                    }
                    item.putArray("polygon", polyArr)
                    detectionsArray.pushMap(item)
                }

                val response = Arguments.createMap().apply {
                    putString("model_id", MODEL_ID)
                    putInt("image_width", origWidth)
                    putInt("image_height", origHeight)
                    putArray("detections", detectionsArray)
                    putString("annotated_image_uri", annotatedUri)
                }
                promise.resolve(response)
            } catch (e: Throwable) {
                promise.reject("ON_DEVICE_DETECT_ERROR", e.message ?: "On-device detection failed", e)
            } finally {
                bitmap?.recycle()
            }
        }
    }

    private enum class CornerKey { TL, TR, BR, BL }

    private fun renderAndSaveAnnotatedBitmap(
        sourceBitmap: Bitmap,
        origWidth: Int,
        origHeight: Int,
        detections: List<ObbDet>,
    ): String {
        val srcW = sourceBitmap.width
        val srcH = sourceBitmap.height
        val maxSide = max(srcW, srcH)
        val outBitmap: Bitmap = if (maxSide > MAX_RENDER_DIM) {
            val ratio = MAX_RENDER_DIM.toFloat() / maxSide.toFloat()
            val targetW = max(1, (srcW * ratio).roundToInt())
            val targetH = max(1, (srcH * ratio).roundToInt())
            val resized = Bitmap.createScaledBitmap(sourceBitmap, targetW, targetH, true)
            val mutable = resized.copy(Bitmap.Config.ARGB_8888, true)
            if (resized !== sourceBitmap) resized.recycle()
            mutable
        } else {
            sourceBitmap.copy(Bitmap.Config.ARGB_8888, true)
        }

        try {
            val cw = outBitmap.width.toFloat()
            val ch = outBitmap.height.toFloat()
            val minDim = min(cw, ch)
            val rx = cw / origWidth.toFloat()
            val ry = ch / origHeight.toFloat()

            val canvas = Canvas(outBitmap)

            val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                style = Paint.Style.FILL
            }
            val strokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                style = Paint.Style.STROKE
                strokeWidth = max(3f, minDim * 0.0055f)
                strokeJoin = Paint.Join.ROUND
                strokeCap = Paint.Cap.ROUND
            }
            val linePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                style = Paint.Style.STROKE
                strokeWidth = max(2f, minDim * 0.0032f)
                strokeCap = Paint.Cap.ROUND
            }
            val chipPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                style = Paint.Style.FILL
            }
            val textPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = Color.WHITE
                textSize = max(22f, minDim * 0.028f)
                typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
            }

            data class CornerEntry(
                val labelText: String,
                val color: Int,
                val cx: Float,
                val cy: Float,
                val corner: CornerKey,
            )

            val cornerGroups = linkedMapOf(
                CornerKey.TL to ArrayList<CornerEntry>(),
                CornerKey.TR to ArrayList<CornerEntry>(),
                CornerKey.BR to ArrayList<CornerEntry>(),
                CornerKey.BL to ArrayList<CornerEntry>(),
            )

            val midX = cw * 0.5f
            val midY = ch * 0.5f

            for (det in detections) {
                val label = CLASS_NAMES.getOrElse(det.classId) { det.classId.toString() }
                val color = classColorInt(label)
                val p = det.polygon
                val x1 = p[0] * rx; val y1 = p[1] * ry
                val x2 = p[2] * rx; val y2 = p[3] * ry
                val x3 = p[4] * rx; val y3 = p[5] * ry
                val x4 = p[6] * rx; val y4 = p[7] * ry

                val path = Path().apply {
                    moveTo(x1, y1)
                    lineTo(x2, y2)
                    lineTo(x3, y3)
                    lineTo(x4, y4)
                    close()
                }

                fillPaint.color = Color.argb(46, Color.red(color), Color.green(color), Color.blue(color))
                canvas.drawPath(path, fillPaint)

                strokePaint.color = color
                canvas.drawPath(path, strokePaint)

                val cx = (x1 + x2 + x3 + x4) * 0.25f
                val cy = (y1 + y2 + y3 + y4) * 0.25f
                val corner = when {
                    cy < midY && cx < midX -> CornerKey.TL
                    cy < midY -> CornerKey.TR
                    cx >= midX -> CornerKey.BR
                    else -> CornerKey.BL
                }
                val text = "$label ${(det.confidence * 100f).roundToInt()}%"
                cornerGroups[corner]?.add(CornerEntry(text, color, cx, cy, corner))
            }

            // Draw leader lines first, then rounded label chips cleanly in each corner
            val margin = max(14f, minDim * 0.018f)
            val padH = max(10f, textPaint.textSize * 0.45f)
            val padV = max(6f, textPaint.textSize * 0.28f)
            val fm = textPaint.fontMetrics
            val textHeight = fm.descent - fm.ascent
            val chipH = textHeight + padV * 2f
            val chipGap = max(8f, chipH * 0.22f)
            val chipRadius = max(8f, chipH * 0.22f)

            data class PlacedChip(
                val rect: RectF,
                val text: String,
                val textX: Float,
                val textY: Float,
                val color: Int,
                val cx: Float,
                val cy: Float,
                val anchorX: Float,
                val anchorY: Float,
            )

            val placed = ArrayList<PlacedChip>()

            for ((corner, entries) in cornerGroups) {
                val isLeft = corner == CornerKey.TL || corner == CornerKey.BL
                val isTop = corner == CornerKey.TL || corner == CornerKey.TR
                entries.forEachIndexed { slot, entry ->
                    val tw = textPaint.measureText(entry.labelText)
                    val chipW = tw + padH * 2f
                    val vOff = slot * (chipH + chipGap)

                    val left = if (isLeft) margin else cw - margin - chipW
                    val top = if (isTop) margin + vOff else ch - margin - vOff - chipH
                    val rect = RectF(left, top, left + chipW, top + chipH)

                    val anchorX = if (isLeft) rect.right else rect.left
                    val anchorY = rect.centerY()
                    val textX = left + padH
                    val textY = top + padV - fm.ascent

                    placed.add(
                        PlacedChip(
                            rect = rect,
                            text = entry.labelText,
                            textX = textX,
                            textY = textY,
                            color = entry.color,
                            cx = entry.cx,
                            cy = entry.cy,
                            anchorX = anchorX,
                            anchorY = anchorY,
                        )
                    )
                }
            }

            for (item in placed) {
                linePaint.color = Color.argb(
                    220,
                    Color.red(item.color),
                    Color.green(item.color),
                    Color.blue(item.color),
                )
                canvas.drawLine(item.cx, item.cy, item.anchorX, item.anchorY, linePaint)
            }

            val dotPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
            val dotRadius = max(4f, minDim * 0.005f)
            for (item in placed) {
                dotPaint.color = item.color
                canvas.drawCircle(item.cx, item.cy, dotRadius, dotPaint)

                chipPaint.color = item.color
                canvas.drawRoundRect(item.rect, chipRadius, chipRadius, chipPaint)
                canvas.drawText(item.text, item.textX, item.textY, textPaint)
            }

            val historyDir = File(reactContext.filesDir, "history")
            if (!historyDir.exists()) historyDir.mkdirs()
            val outFile = File(historyDir, "det_${System.currentTimeMillis()}.jpg")
            FileOutputStream(outFile).use { fos ->
                outBitmap.compress(Bitmap.CompressFormat.JPEG, 92, fos)
                fos.flush()
            }
            return "file://${outFile.absolutePath}"
        } finally {
            outBitmap.recycle()
        }
    }

    private data class LoadedBitmap(
        val bitmap: Bitmap,
        val origWidth: Int,
        val origHeight: Int,
    )

    private fun openImageStream(uriString: String): InputStream {
        val uri = Uri.parse(uriString)
        return when (uri.scheme) {
            "content", "android.resource" -> {
                reactContext.contentResolver.openInputStream(uri)
                    ?: throw IllegalStateException("Cannot open content URI: $uriString")
            }
            "file" -> FileInputStream(File(uri.path ?: throw IllegalStateException("Invalid file URI")))
            null -> FileInputStream(File(uriString))
            else -> reactContext.contentResolver.openInputStream(uri)
                ?: throw IllegalStateException("Unsupported URI: $uriString")
        }
    }

    private fun loadOrientedBitmap(uriString: String): LoadedBitmap {
        val orientation = try {
            openImageStream(uriString).use { stream ->
                ExifInterface(stream).getAttributeInt(
                    ExifInterface.TAG_ORIENTATION,
                    ExifInterface.ORIENTATION_NORMAL
                )
            }
        } catch (_: Exception) {
            ExifInterface.ORIENTATION_NORMAL
        }

        val boundsOpts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        openImageStream(uriString).use { BitmapFactory.decodeStream(it, null, boundsOpts) }
        val rawW = boundsOpts.outWidth
        val rawH = boundsOpts.outHeight
        if (rawW <= 0 || rawH <= 0) {
            throw IllegalStateException("Could not decode image dimensions")
        }

        var sampleSize = 1
        val maxDim = max(rawW, rawH)
        while (maxDim / (sampleSize * 2) >= INPUT_SIZE * 2) {
            sampleSize *= 2
        }

        val decodeOpts = BitmapFactory.Options().apply {
            inSampleSize = sampleSize
            inPreferredConfig = Bitmap.Config.ARGB_8888
        }
        val decoded = openImageStream(uriString).use { BitmapFactory.decodeStream(it, null, decodeOpts) }
            ?: throw IllegalStateException("Could not decode image bitmap")

        val matrix = Matrix()
        var swapDims = false
        when (orientation) {
            ExifInterface.ORIENTATION_ROTATE_90 -> {
                matrix.postRotate(90f)
                swapDims = true
            }
            ExifInterface.ORIENTATION_ROTATE_180 -> matrix.postRotate(180f)
            ExifInterface.ORIENTATION_ROTATE_270 -> {
                matrix.postRotate(270f)
                swapDims = true
            }
            ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> matrix.postScale(-1f, 1f)
            ExifInterface.ORIENTATION_FLIP_VERTICAL -> matrix.postScale(1f, -1f)
            ExifInterface.ORIENTATION_TRANSPOSE -> {
                matrix.postRotate(90f)
                matrix.postScale(-1f, 1f)
                swapDims = true
            }
            ExifInterface.ORIENTATION_TRANSVERSE -> {
                matrix.postRotate(270f)
                matrix.postScale(-1f, 1f)
                swapDims = true
            }
        }

        val oriented = if (!matrix.isIdentity) {
            val rotated = Bitmap.createBitmap(decoded, 0, 0, decoded.width, decoded.height, matrix, true)
            if (rotated !== decoded) decoded.recycle()
            rotated
        } else {
            decoded
        }

        val origW = if (swapDims) rawH else rawW
        val origH = if (swapDims) rawW else rawH
        return LoadedBitmap(oriented, origW, origH)
    }

    private data class ObbDet(
        val classId: Int,
        val confidence: Float,
        val box: FloatArray,
        val polygon: FloatArray,
        val pts: Array<Point2F>,
    )

    private data class Point2F(val x: Float, val y: Float)

    private fun parseObbOutput(
        outBuf: FloatBuffer,
        outShape: LongArray,
        confThreshold: Float,
        padX: Float,
        padY: Float,
        scale: Float,
        scaleXToOrig: Float,
        scaleYToOrig: Float,
        origWidth: Int,
        origHeight: Int,
    ): List<ObbDet> {
        if (outShape.size != 3) {
            throw IllegalStateException("Unexpected ONNX output shape: ${outShape.contentToString()}")
        }
        val channels = outShape[1].toInt()
        val numAnchors = outShape[2].toInt()
        val numClasses = channels - 5
        if (numClasses <= 0) {
            throw IllegalStateException("Invalid OBB output channels: $channels")
        }

        val detections = ArrayList<ObbDet>()
        val maxW = origWidth.toFloat()
        val maxH = origHeight.toFloat()

        for (i in 0 until numAnchors) {
            var bestClass = 0
            var bestScore = -1f
            for (c in 0 until numClasses) {
                val score = outBuf.get((4 + c) * numAnchors + i)
                if (score > bestScore) {
                    bestScore = score
                    bestClass = c
                }
            }
            if (bestScore < confThreshold) continue

            val cxLb = outBuf.get(0 * numAnchors + i)
            val cyLb = outBuf.get(1 * numAnchors + i)
            val wLb = outBuf.get(2 * numAnchors + i)
            val hLb = outBuf.get(3 * numAnchors + i)
            val angle = outBuf.get((4 + numClasses) * numAnchors + i)

            val cx = ((cxLb - padX) / scale) * scaleXToOrig
            val cy = ((cyLb - padY) / scale) * scaleYToOrig
            val w = (wLb / scale) * scaleXToOrig
            val h = (hLb / scale) * scaleYToOrig

            val cosA = cos(angle.toDouble()).toFloat()
            val sinA = sin(angle.toDouble()).toFloat()
            val dx1 = (w * 0.5f) * cosA
            val dy1 = (w * 0.5f) * sinA
            val dx2 = -(h * 0.5f) * sinA
            val dy2 = (h * 0.5f) * cosA

            val x1 = (cx + dx1 + dx2).coerceIn(0f, maxW)
            val y1 = (cy + dy1 + dy2).coerceIn(0f, maxH)
            val x2 = (cx + dx1 - dx2).coerceIn(0f, maxW)
            val y2 = (cy + dy1 - dy2).coerceIn(0f, maxH)
            val x3 = (cx - dx1 - dx2).coerceIn(0f, maxW)
            val y3 = (cy - dy1 - dy2).coerceIn(0f, maxH)
            val x4 = (cx - dx1 + dx2).coerceIn(0f, maxW)
            val y4 = (cy - dy1 + dy2).coerceIn(0f, maxH)

            val minX = min(min(x1, x2), min(x3, x4))
            val minY = min(min(y1, y2), min(y3, y4))
            val maxX = max(max(x1, x2), max(x3, x4))
            val maxY = max(max(y1, y2), max(y3, y4))

            val pts = arrayOf(Point2F(x1, y1), Point2F(x2, y2), Point2F(x3, y3), Point2F(x4, y4))
            detections.add(
                ObbDet(
                    classId = bestClass,
                    confidence = bestScore,
                    box = floatArrayOf(minX, minY, maxX, maxY),
                    polygon = floatArrayOf(x1, y1, x2, y2, x3, y3, x4, y4),
                    pts = pts,
                )
            )
        }
        return detections
    }

    private fun rotatedNms(detections: List<ObbDet>, iouThreshold: Float): List<ObbDet> {
        if (detections.size <= 1) return detections
        val sorted = detections.sortedByDescending { it.confidence }
        val kept = ArrayList<ObbDet>()
        for (cand in sorted) {
            var suppressed = false
            for (k in kept) {
                if (k.classId != cand.classId) continue
                if (cand.box[2] <= k.box[0] || cand.box[0] >= k.box[2] ||
                    cand.box[3] <= k.box[1] || cand.box[1] >= k.box[3]
                ) {
                    continue
                }
                if (polygonIoU(cand.pts, k.pts) > iouThreshold) {
                    suppressed = true
                    break
                }
            }
            if (!suppressed) kept.add(cand)
        }
        return kept
    }

    private fun polygonArea(poly: List<Point2F>): Float {
        if (poly.size < 3) return 0f
        var sum = 0f
        for (i in poly.indices) {
            val a = poly[i]
            val b = poly[(i + 1) % poly.size]
            sum += a.x * b.y - b.x * a.y
        }
        return abs(sum) * 0.5f
    }

    private fun ensureCCW(pts: Array<Point2F>): List<Point2F> {
        var signedArea = 0f
        for (i in pts.indices) {
            val a = pts[i]
            val b = pts[(i + 1) % pts.size]
            signedArea += a.x * b.y - b.x * a.y
        }
        return if (signedArea >= 0f) pts.toList() else pts.reversed()
    }

    private fun polygonIoU(p1: Array<Point2F>, p2: Array<Point2F>): Float {
        val subj = ensureCCW(p1)
        val clip = ensureCCW(p2)
        var output = subj

        for (i in clip.indices) {
            val a = clip[i]
            val b = clip[(i + 1) % clip.size]
            val input = output
            if (input.isEmpty()) return 0f
            val next = ArrayList<Point2F>()
            var s = input.last()
            for (e in input) {
                val eInside = cross(a, b, e) >= 0f
                val sInside = cross(a, b, s) >= 0f
                if (eInside) {
                    if (!sInside) {
                        intersect(s, e, a, b)?.let { next.add(it) }
                    }
                    next.add(e)
                } else if (sInside) {
                    intersect(s, e, a, b)?.let { next.add(it) }
                }
                s = e
            }
            output = next
        }

        val interArea = polygonArea(output)
        if (interArea <= 0f) return 0f
        val unionArea = polygonArea(subj) + polygonArea(clip) - interArea
        return if (unionArea > 0f) interArea / unionArea else 0f
    }

    private fun cross(a: Point2F, b: Point2F, p: Point2F): Float =
        (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)

    private fun intersect(s: Point2F, e: Point2F, a: Point2F, b: Point2F): Point2F? {
        val dx1 = e.x - s.x
        val dy1 = e.y - s.y
        val dx2 = b.x - a.x
        val dy2 = b.y - a.y
        val denom = dx1 * dy2 - dy1 * dx2
        if (abs(denom) < 1e-7f) return null
        val t = ((a.x - s.x) * dy2 - (a.y - s.y) * dx2) / denom
        return Point2F(s.x + t * dx1, s.y + t * dy1)
    }
}
