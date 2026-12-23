package api

import (
	"io"
	"net/http"
	"strconv"

	"taskio/internal/imagesize"
	"taskio/internal/store"
)

// assetBodyMax bounds what is read before the size is known. The refusal a caller gets names
// the instance's own limit rather than this.
const assetBodyMax = 64 << 20

// putAsset takes the bytes as the raw request body.
//
// Not multipart: there is one file and no fields, and a paste handler assembling a multipart
// body is thirty lines that do nothing.
func (s *Server) putAsset(w http.ResponseWriter, r *http.Request) {
	body, err := io.ReadAll(io.LimitReader(r.Body, assetBodyMax))
	if err != nil {
		s.fail(w, r, err)
		return
	}
	asset, err := s.store.PutAsset(r.Context(), principalOf(r).ID, r.Header.Get("Content-Type"), body)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	out := map[string]any{
		"id":           asset.ID,
		"url":          asset.URL(),
		"content_type": asset.ContentType,
		"size":         asset.Size,
		// So a client knows whether to embed it or link to it, rather than guessing from the
		// type it happened to send.
		"image": store.IsImage(asset.ContentType),
	}
	if asset.Image.Width > 0 {
		drawn := drawnSize(asset.Image)
		out["width"], out["height"] = drawn.Width, drawn.Height
	}
	writeJSON(w, http.StatusCreated, out)
}

// imageBody is the size an image is meant to be drawn at, in CSS pixels: its pixels over the
// density its file says, so a Retina screenshot is the size it was on screen.
type imageBody struct {
	Width  int `json:"width"`
	Height int `json:"height"`
}

func drawnSize(size imagesize.Size) imageBody {
	w, h := size.Drawn()
	return imageBody{Width: w, Height: h}
}

// imagesIn is the size each picture some words name is meant to be drawn at, by asset id, so it is
// drawn at that size from the first frame rather than a pixel for a pixel.
func (s *Server) imagesIn(r *http.Request, texts []string) (map[string]imageBody, error) {
	sizes, err := s.store.AssetSizes(r.Context(), principalOf(r).ID, store.AssetIDs(texts...))
	if err != nil {
		return nil, err
	}
	images := make(map[string]imageBody, len(sizes))
	for id, size := range sizes {
		images[id] = drawnSize(size)
	}
	return images, nil
}

// getAsset serves one, scoped to its owner.
//
// The headers are belt and braces against the allowlist and the sniff both being wrong: a file
// endpoint on the same origin as the app is the classic way a stored XSS arrives.
//
// Disposition is per type rather than always inline: an image or a PDF is meant to be looked at,
// and everything else is handed over as a download, because a browser that decides for itself
// what a .txt is has to be told not to.
//
// A room's token opens what its room was shown and what is in the tasks its room reaches, and is told
// of anything else what it would be of a picture that does not exist.
func (s *Server) getAsset(w http.ResponseWriter, r *http.Request) {
	if tok := tokenOf(r); tok != nil && tok.RoomID != "" {
		shown, err := s.store.RoomShows(r.Context(), tok.RoomID, r.PathValue("id"))
		if err == nil && !shown {
			shown, err = s.store.TasksShow(r.Context(), principalOf(r).ID, reachOf(r), r.PathValue("id"))
		}
		if err != nil {
			s.fail(w, r, err)
			return
		}
		if !shown {
			refuse(w, http.StatusNotFound, CodeNotFound, "There is no such image.")
			return
		}
	}
	asset, err := s.store.Asset(r.Context(), principalOf(r).ID, r.PathValue("id"))
	if err != nil {
		s.fail(w, r, err)
		return
	}
	etag := `"` + hexOf(asset.SHA256[:16]) + `"`
	// Content is addressed by hash, so a stored asset never changes.
	w.Header().Set("ETag", etag)
	w.Header().Set("Cache-Control", "private, max-age=31536000, immutable")
	if r.Header.Get("If-None-Match") == etag {
		w.WriteHeader(http.StatusNotModified)
		return
	}

	body, err := s.store.AssetBytes(r.Context(), asset.ID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	w.Header().Set("Content-Type", asset.ContentType)
	w.Header().Set("Content-Length", strconv.FormatInt(asset.Size, 10))
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Disposition", string(store.DispositionOf(asset.ContentType)))
	w.Header().Set("Content-Security-Policy", "default-src 'none'; sandbox")
	w.Write(body)
}

const hexDigits = "0123456789abcdef"

func hexOf(b []byte) string {
	out := make([]byte, len(b)*2)
	for i, c := range b {
		out[i*2] = hexDigits[c>>4]
		out[i*2+1] = hexDigits[c&0xf]
	}
	return string(out)
}
