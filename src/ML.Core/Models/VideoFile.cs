using ML.Core.Extensions;

namespace ML.Core.Models;

/// <summary>
/// Video file entity
/// </summary>
public class VideoFile
{
    /// <summary>
    /// File was check
    /// </summary>
    public bool Checked { get; set; } = false;

    /// <summary>
    /// Comment to video
    /// </summary>
    public string Comment { get; set; }

    /// <summary>
    /// Duration of video file
    /// </summary>
    public string Duration { get; set; }

    /// <summary>
    /// Video file extension
    /// </summary>
    public string Extension { get; set; }

    /// <summary>
    /// Video file name
    /// </summary>
    public string FileName { get; set; }

    /// <summary>
    /// Video file path and name
    /// </summary>
    public string FullName { get; init; }

    /// <summary>
    /// Genre of video
    /// </summary>
    public List<string> Genre { get; set; }

    /// <summary>
    /// Video file path
    /// </summary>
    public string? Path { get; set; }

    /// <summary>
    /// Rating of video
    /// </summary>
    public string Rating { get; set; }

    /// <summary>
    /// Video file size
    /// </summary>
    public long Size { get; set; }

    /// <summary>
    /// Readable file size
    /// </summary>
    public string SizeString => GetReadableSize();

    /// <summary>
    /// Title of video file
    /// </summary>
    public string Title { get; set; }

    /// <summary>
    /// Random thumbnail of video file
    /// </summary>
    public byte[] Thumbnail { get; set; }

    /// <summary>
    /// Initializes a new instance of the <see cref="VideoFile"/> class.
    /// </summary>
    /// <param name="fullName">File path and name</param>
    public VideoFile(string fullName)
    {
        FullName = fullName;
    }

    private string GetReadableSize()
    {
        var fileSize = new FileSizeValue(Size);
        fileSize.GetPrettySize();
        return fileSize.GetPrettyString();
    }
}