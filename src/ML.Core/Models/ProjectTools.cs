namespace ML.Core.Models;

/// <summary>
/// Common project tools
/// </summary>
public static class ProjectTools
{
    /// <summary>
    /// Available video file extensions
    /// </summary>
    public static readonly string[] AvailableExtensions =
    {
        ".3g2", ".3gp", ".amv", ".avi", ".f4v", ".flv", ".m2v",
        ".m4v", ".mkv", ".mov", ".mp4", ".mpe", ".mpeg", ".mpg",
        ".mpv", ".ogg", ".ogv", ".vob", ".webm", ".wmv", ".yuv"
    };

    /// <summary>
    /// Array with file size headers
    /// </summary>
    public static readonly string[] SizeArray = { "b", "kb", "mb", "gb", "tb", "pb", "eb" };
}