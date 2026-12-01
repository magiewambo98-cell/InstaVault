import { useState } from 'react';
import Cropper from 'react-easy-crop';
import { cropToBlob, imageSrc, uploadImage } from '../lib/images';

const RATIOS = [
  { label: 'Original', value: null },
  { label: '1:1', value: 1 },
  { label: '4:5', value: 4 / 5 },
  { label: '1.91:1', value: 1.91 },
  { label: '9:16', value: 9 / 16 },
];

/**
 * Crops one image. The result is uploaded to the server and its
 * reference is handed to `onApply`; the original is never touched.
 */
export default function CropPanel({ source, onApply, onCancel, onError }) {
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [ratio, setRatio] = useState(null);
  const [naturalRatio, setNaturalRatio] = useState(1);
  const [area, setArea] = useState(null);
  const [working, setWorking] = useState(false);

  const apply = async () => {
    if (!area) return;
    setWorking(true);
    try {
      onApply(await uploadImage(await cropToBlob(source, area)));
    } catch (error) {
      onError(error.message);
      setWorking(false);
    }
  };

  return (
    <div className="crop-editor">
      <div className="tool-heading">
        <h3>Crop image</h3>
        <button className="text-button" type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>

      <div className="crop-stage">
        <Cropper
          image={imageSrc(source)}
          crop={crop}
          zoom={zoom}
          aspect={ratio ?? naturalRatio}
          onCropChange={setCrop}
          onZoomChange={setZoom}
          onCropComplete={(_, pixels) => setArea(pixels)}
          onMediaLoaded={({ naturalWidth, naturalHeight }) =>
            setNaturalRatio(naturalWidth / naturalHeight || 1)
          }
        />
      </div>

      <label className="field crop-controls">
        <span>Zoom: {zoom.toFixed(1)}×</span>
        <input
          type="range"
          min="1"
          max="3"
          step="0.1"
          value={zoom}
          onChange={(event) => setZoom(Number(event.target.value))}
        />
      </label>

      <div className="crop-aspect-buttons">
        {RATIOS.map((option) => (
          <button
            key={option.label}
            type="button"
            className={`button ${ratio === option.value ? 'button-primary' : 'button-secondary'}`}
            onClick={() => setRatio(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>

      <button
        className="button button-primary full-button"
        type="button"
        onClick={apply}
        disabled={working || !area}
      >
        {working ? 'Saving crop…' : 'Apply crop'}
      </button>

      <p className="small-note">
        Instagram feed posts accept shapes between 4:5 (portrait) and
        1.91:1 (landscape). Only this draft changes.
      </p>
    </div>
  );
}
